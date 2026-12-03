import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { feeAccountScopeWhere, isFeeStaff } from './fee-accounts.service';
import { allocate, changePaid, lockAccount, sumMoney, unallocate } from './ledger';
import { localDateTime, localDayRange, localYmd } from './local-time';
import { fmt, type Money, money, minMoney, parseYmd, ymd } from './money';
import type {
  CashClosingListQueryDto,
  CreateCashClosingDto,
  CreatePaymentDto,
  CreateRefundDto,
  PaymentListQueryDto,
  RefundListQueryDto,
} from './payments.dto';
import { buildPdf, type PdfLine } from './receipt-pdf';

type Tx = Prisma.TransactionClient;

const IDEMPOTENCY_RE = /^[A-Za-z0-9_-]{8,64}$/;

const PAYMENT_SELECT = {
  id: true,
  instituteId: true,
  branchId: true,
  studentId: true,
  feeAccountId: true,
  amount: true,
  mode: true,
  status: true,
  upiReference: true,
  gatewayPayId: true,
  receivedAt: true,
  note: true,
  voidedAt: true,
  voidReason: true,
  collectedBy: { select: { id: true, email: true, phone: true } },
  student: { select: { userId: true, fullName: true, studentCode: true, photoFileId: true } },
  receipt: { select: { receiptNo: true, issuedAt: true } },
  feeAccount: {
    select: { enrollment: { select: { batch: { select: { id: true, code: true, name: true } } } } },
  },
  allocations: {
    select: { amount: true, installment: { select: { id: true, seq: true, dueDate: true } } },
  },
  refunds: { select: { id: true, amount: true, status: true, paidAt: true } },
} satisfies Prisma.PaymentSelect;

type PaymentRow = Prisma.PaymentGetPayload<{ select: typeof PAYMENT_SELECT }>;

/** Payments list search: student ka naam, student ID, mobile (student ya guardian), ya receipt no. */
function paymentSearchWhere(s: string): Prisma.PaymentWhereInput {
  const digits = s.replace(/\D/g, '');
  return {
    OR: [
      { student: { fullName: { contains: s, mode: 'insensitive' } } },
      { student: { studentCode: { contains: s, mode: 'insensitive' } } },
      { receipt: { receiptNo: { contains: s, mode: 'insensitive' } } },
      ...(digits.length >= 4
        ? [
            { student: { user: { phone: { contains: digits } } } },
            { student: { guardians: { some: { phone: { contains: digits } } } } },
          ]
        : []),
    ],
  };
}

function paymentView(p: PaymentRow) {
  const refunded = sumMoney(p.refunds.filter((r) => r.status === 'paid').map((r) => r.amount));
  return {
    id: p.id,
    branchId: p.branchId,
    feeAccountId: p.feeAccountId,
    student: p.student,
    batch: p.feeAccount.enrollment.batch,
    amount: fmt(p.amount),
    refundedAmount: fmt(refunded),
    mode: p.mode,
    status: p.status,
    upiReference: p.upiReference,
    gatewayPaymentId: p.gatewayPayId,
    receivedAt: p.receivedAt,
    note: p.note,
    collectedBy: p.collectedBy,
    voidedAt: p.voidedAt,
    voidReason: p.voidReason,
    receiptNo: p.receipt?.receiptNo ?? null,
    allocations: p.allocations
      .map((a) => ({
        installmentId: a.installment.id,
        seq: a.installment.seq,
        dueDate: ymd(a.installment.dueDate),
        amount: fmt(a.amount),
      }))
      .sort((a, b) => a.seq - b.seq),
    refunds: p.refunds.map((r) => ({ ...r, amount: fmt(r.amount) })),
  };
}

function paymentScopeWhere(ctx: AccessContext): Prisma.PaymentWhereInput {
  return { instituteId: ctx.instituteId, feeAccount: feeAccountScopeWhere(ctx) };
}

const isUniqueViolation = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/**
 * Step 3b: payment lena (cash/UPI), receipt, void, refund, roz ka cash closing.
 * Har paise wala kaam fee account ki row lock ke andar (ledger.ts).
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notify: NotificationsService,
  ) {}

  async timezone(instituteId: string): Promise<string> {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: { timezone: true },
    });
    return s?.timezone ?? 'Asia/Kolkata';
  }

  private async assertBranch(ctx: AccessContext, branchId?: string) {
    if (!branchId) return;
    const b = await this.prisma.branch.findFirst({
      where: { id: branchId, instituteId: ctx.instituteId, deletedAt: null },
    });
    assertBranchInScope(ctx, b);
  }

  // ---------------------------------------------------------------- collect

  /** RCP-BR01-2026-00042: branch + saal ka counter (race-safe upsert) */
  private async nextReceiptNo(tx: Tx, branchId: string, year: number): Promise<string> {
    const b = await tx.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { code: true },
    });
    const rows = await tx.$queryRaw<{ last_value: number }[]>`
      INSERT INTO branch_counters (branch_id, counter_type, year, last_value)
      VALUES (${branchId}::uuid, 'receipt'::"CounterType", ${year}, 1)
      ON CONFLICT (branch_id, counter_type, year)
      DO UPDATE SET last_value = branch_counters.last_value + 1
      RETURNING last_value`;
    return `RCP-${b.code}-${year}-${String(rows[0].last_value).padStart(5, '0')}`;
  }

  private async cashDayClosed(tx: Tx | PrismaService, branchId: string, day: string) {
    const c = await tx.cashClosing.findUnique({
      where: { branchId_businessDate: { branchId, businessDate: parseYmd(day) } },
      select: { id: true },
    });
    return !!c;
  }

  /** Same Idempotency-Key dobara aaye: wahi payment lautao (agar request bhi wahi ho) */
  async replay(ctx: AccessContext, key: string, dto: CreatePaymentDto) {
    const p = await this.prisma.payment.findUnique({
      where: { idempotencyKey: key },
      select: PAYMENT_SELECT,
    });
    if (!p) return null;
    const same =
      p.instituteId === ctx.instituteId &&
      p.feeAccountId === dto.feeAccountId &&
      p.mode === dto.mode &&
      p.amount.eq(money(dto.amount));
    if (!same) {
      throw ApiError.conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different payment',
      );
    }
    return paymentView(p);
  }

  async collect(ctx: AccessContext, dto: CreatePaymentDto, key: string | undefined, rid?: string) {
    if (!key || !IDEMPOTENCY_RE.test(key)) {
      throw ApiError.unprocessable(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Idempotency-Key header (8-64 chars: letters, digits, - _) is required',
      );
    }
    const prior = await this.replay(ctx, key, dto);
    if (prior) return { payment: prior, replayed: true };

    if (dto.mode === 'upi' && !dto.upiReference) {
      throw ApiError.unprocessable('UPI_REFERENCE_REQUIRED', 'UPI reference (UTR) is required');
    }
    if (!isFeeStaff(ctx)) throw ApiError.notFound('Fee account not found');
    const acc0 = await this.prisma.studentFeeAccount.findFirst({
      where: { AND: [feeAccountScopeWhere(ctx), { id: dto.feeAccountId }] },
      select: { id: true },
    });
    if (!acc0) throw ApiError.notFound('Fee account not found');

    const tz = await this.timezone(ctx.instituteId);
    const now = new Date();
    const today = localYmd(tz, now);

    let paymentId: string;
    try {
      paymentId = await this.prisma.$transaction((tx) =>
        this.collectInTx(tx, ctx, dto, key, now, today, rid),
      );
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // do request ek saath aaye: jo jeeta uska result lautao
      const again = await this.replay(ctx, key, dto);
      if (again) return { payment: again, replayed: true };
      throw ApiError.conflict(
        'DUPLICATE_PAYMENT',
        'A matching payment was recorded at the same time',
      );
    }
    return { payment: await this.get(ctx, paymentId), replayed: false };
  }

  /** Payment + allocation + receipt + audit; caller ka transaction (admission bhi use karta hai) */
  async collectInTx(
    tx: Tx,
    ctx: AccessContext,
    dto: CreatePaymentDto,
    key: string,
    now: Date,
    today: string,
    rid?: string,
  ): Promise<string> {
    const amount = money(dto.amount);
    if (dto.mode === 'upi' && !dto.upiReference) {
      throw ApiError.unprocessable('UPI_REFERENCE_REQUIRED', 'UPI reference (UTR) is required');
    }
    const acc = await lockAccount(tx, dto.feeAccountId);
    if (acc.status !== 'open') {
      throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
    }
    if (amount.gt(acc.balanceAmount)) {
      throw ApiError.unprocessable(
        'AMOUNT_EXCEEDS_BALANCE',
        `Amount ${fmt(amount)} is more than the pending fees ${fmt(acc.balanceAmount)}`,
      );
    }
    if (dto.mode === 'cash' && (await this.cashDayClosed(tx, acc.branchId, today))) {
      throw ApiError.unprocessable('CASH_DAY_CLOSED', `Cash for ${today} is already closed`);
    }
    if (dto.upiReference) {
      const dup = await tx.payment.findFirst({
        where: {
          instituteId: ctx.instituteId,
          upiReference: dto.upiReference,
          status: { not: 'voided' },
        },
        select: { id: true },
      });
      if (dup) {
        throw ApiError.conflict(
          'DUPLICATE_UPI_REFERENCE',
          'This UPI reference is already recorded',
        );
      }
    }
    const p = await tx.payment.create({
      data: {
        instituteId: ctx.instituteId,
        branchId: acc.branchId,
        studentId: acc.enrollment.studentId,
        feeAccountId: acc.id,
        amount,
        mode: dto.mode,
        status: 'success',
        upiReference: dto.mode === 'upi' ? dto.upiReference : null,
        collectedById: ctx.userId,
        idempotencyKey: key,
        receivedAt: now,
        note: dto.note ?? null,
      },
      select: { id: true },
    });
    const parts = await allocate(tx, acc.id, amount);
    await tx.paymentAllocation.createMany({
      data: parts.map((x) => ({
        paymentId: p.id,
        installmentId: x.installmentId,
        amount: x.amount,
      })),
    });
    const after = await changePaid(tx, acc, amount);
    const receiptNo = await this.nextReceiptNo(tx, acc.branchId, Number(today.slice(0, 4)));
    await tx.receipt.create({ data: { paymentId: p.id, branchId: acc.branchId, receiptNo } });
    await this.audit.log(
      {
        action: 'payment.collected',
        entityType: 'payment',
        entityId: p.id,
        instituteId: ctx.instituteId,
        branchId: acc.branchId,
        actorUserId: ctx.userId,
        before: { balance: fmt(acc.balanceAmount) },
        after: { amount: fmt(amount), mode: dto.mode, receiptNo, balance: fmt(after.balance) },
        requestId: rid,
      },
      tx,
    );
    return p.id;
  }

  /**
   * Phase 9 M2: Razorpay se capture hua online payment. Caller ne fee account LOCK kar liya hai
   * aur amount <= balance check kar liya hai (gateway order service). Allocation + receipt + audit
   * wahi niyam jo cash/UPI mein. collectedBy null (student ne khud pay kiya).
   */
  async recordOnlineInTx(
    tx: Tx,
    acc: Awaited<ReturnType<typeof lockAccount>>,
    p: {
      amount: Money;
      gatewayAccountId: string;
      providerOrderId: string;
      providerPaymentId: string;
      gatewayOrderId: string;
    },
  ): Promise<{ paymentId: string; receiptNo: string }> {
    const tz = await this.timezone(acc.instituteId);
    const now = new Date();
    const pay = await tx.payment.create({
      data: {
        instituteId: acc.instituteId,
        branchId: acc.branchId,
        studentId: acc.enrollment.studentId,
        feeAccountId: acc.id,
        amount: p.amount,
        mode: 'online',
        status: 'success',
        gatewayAccountId: p.gatewayAccountId,
        gatewayOrderId: p.providerOrderId,
        gatewayPayId: p.providerPaymentId,
        idempotencyKey: `rzp:${p.providerPaymentId}`.slice(0, 64),
        receivedAt: now,
      },
      select: { id: true },
    });
    const parts = await allocate(tx, acc.id, p.amount);
    await tx.paymentAllocation.createMany({
      data: parts.map((x) => ({
        paymentId: pay.id,
        installmentId: x.installmentId,
        amount: x.amount,
      })),
    });
    const after = await changePaid(tx, acc, p.amount);
    const receiptNo = await this.nextReceiptNo(
      tx,
      acc.branchId,
      Number(localYmd(tz, now).slice(0, 4)),
    );
    await tx.receipt.create({ data: { paymentId: pay.id, branchId: acc.branchId, receiptNo } });
    await this.audit.log(
      {
        action: 'payment.collected',
        entityType: 'payment',
        entityId: pay.id,
        instituteId: acc.instituteId,
        branchId: acc.branchId,
        actorUserId: acc.enrollment.studentId,
        before: { balance: fmt(acc.balanceAmount) },
        after: {
          amount: fmt(p.amount),
          mode: 'online',
          receiptNo,
          balance: fmt(after.balance),
          gatewayOrderId: p.gatewayOrderId,
          providerPaymentId: p.providerPaymentId,
        },
      },
      tx,
    );
    await this.notify.send(tx, {
      template: 'payment.success',
      vars: { amount: fmt(p.amount), receiptNo },
      instituteId: acc.instituteId,
      branchId: acc.branchId,
      to: { userIds: [acc.enrollment.studentId] },
      data: { paymentId: pay.id, route: '/fees' },
    });
    await this.notify.send(tx, {
      template: 'payment.online_received',
      vars: { amount: fmt(p.amount), receiptNo },
      instituteId: acc.instituteId,
      branchId: acc.branchId,
      to: { roles: ['branch_admin'] },
      data: { paymentId: pay.id },
    });
    return { paymentId: pay.id, receiptNo };
  }

  // ------------------------------------------------------------------ reads

  private async findScoped(ctx: AccessContext, id: string) {
    const p = await this.prisma.payment.findFirst({
      where: { AND: [paymentScopeWhere(ctx), { id }] },
      select: PAYMENT_SELECT,
    });
    if (!p) throw ApiError.notFound('Payment not found');
    return p;
  }

  async get(ctx: AccessContext, id: string) {
    return paymentView(await this.findScoped(ctx, id));
  }

  async list(ctx: AccessContext, q: PaymentListQueryDto) {
    await this.assertBranch(ctx, q.branchId);
    const tz = await this.timezone(ctx.instituteId);
    const receivedAt: Prisma.DateTimeFilter = {};
    if (q.from) receivedAt.gte = localDayRange(tz, q.from).start;
    if (q.to) receivedAt.lt = localDayRange(tz, q.to).end;
    const search = q.q?.trim();
    const where: Prisma.PaymentWhereInput = {
      AND: [
        paymentScopeWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.mode ? { mode: q.mode } : {},
        q.status ? { status: q.status } : { status: { in: ['success', 'voided'] } },
        q.collectedBy ? { collectedById: q.collectedBy } : {},
        q.studentId ? { studentId: q.studentId } : {},
        q.feeAccountId ? { feeAccountId: q.feeAccountId } : {},
        q.batchId ? { feeAccount: { enrollment: { batchId: q.batchId } } } : {},
        q.courseId
          ? {
              feeAccount: {
                enrollment: { batch: { courses: { some: { courseId: q.courseId } } } },
              },
            }
          : {},
        q.from || q.to ? { receivedAt } : {},
        search ? paymentSearchWhere(search) : {},
      ],
    };
    const [rows, total, sum] = await this.prisma.$transaction([
      this.prisma.payment.findMany({
        where,
        select: PAYMENT_SELECT,
        orderBy: { receivedAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.aggregate({
        where: { AND: [where, { status: 'success' }] },
        _sum: { amount: true },
      }),
    ]);
    return {
      ...paged(rows.map(paymentView), total, q),
      totals: { collected: fmt(sum._sum.amount ?? money(0)) },
    };
  }

  /** Receipt PDF - har baar data se banti hai */
  async receiptPdf(ctx: AccessContext, id: string): Promise<{ name: string; data: Buffer }> {
    const p = await this.findScoped(ctx, id);
    if (!p.receipt) throw ApiError.notFound('Receipt not found');
    const [inst, branch, acc] = await Promise.all([
      this.prisma.institute.findUniqueOrThrow({
        where: { id: ctx.instituteId },
        select: { name: true, settings: { select: { timezone: true, receiptFooter: true } } },
      }),
      this.prisma.branch.findUniqueOrThrow({
        where: { id: p.branchId },
        select: { name: true, address: true, phone: true },
      }),
      this.prisma.studentFeeAccount.findUniqueOrThrow({
        where: { id: p.feeAccountId },
        select: {
          netAmount: true,
          paidAmount: true,
          balanceAmount: true,
          enrollment: { select: { batch: { select: { name: true } } } },
        },
      }),
    ]);
    const tz = inst.settings?.timezone ?? 'Asia/Kolkata';
    const rs = (m: Money) => `Rs. ${fmt(m)}`;
    const lines: PdfLine[] = [
      { text: inst.name, size: 15, bold: true },
      { text: [branch.name, branch.address, branch.phone].filter(Boolean).join(' | '), size: 8 },
      { text: '', rule: true, gapBefore: 4 },
      {
        text: p.status === 'voided' ? 'FEE RECEIPT  -  VOIDED' : 'FEE RECEIPT',
        size: 12,
        bold: true,
      },
      { text: `Receipt No: ${p.receipt.receiptNo}`, right: localDateTime(tz, p.receivedAt) },
      { text: `Student: ${p.student.fullName} (${p.student.studentCode})` },
      { text: `Batch: ${acc.enrollment.batch.name}` },
      {
        text: `Mode: ${p.mode.toUpperCase()}${
          p.upiReference
            ? `  Ref: ${p.upiReference}`
            : p.gatewayPayId
              ? `  Ref: ${p.gatewayPayId}`
              : ''
        }`,
      },
      { text: '', rule: true, gapBefore: 4 },
      ...paymentView(p).allocations.map((a) => ({
        text: `Installment ${a.seq} (due ${a.dueDate})`,
        right: `Rs. ${a.amount}`,
      })),
      { text: '', rule: true, gapBefore: 2 },
      { text: 'Amount Received', bold: true, size: 11, right: rs(p.amount) },
      { text: 'Total Fees (net)', size: 9, right: rs(acc.netAmount), gapBefore: 6 },
      { text: 'Total Paid', size: 9, right: rs(acc.paidAmount) },
      { text: 'Balance Due', size: 9, right: rs(acc.balanceAmount) },
    ];
    if (p.status === 'voided') {
      lines.push({ text: `Voided: ${p.voidReason ?? ''}`, size: 9, gapBefore: 8 });
    }
    lines.push({
      text: `Received by: ${p.collectedBy?.email ?? p.collectedBy?.phone ?? '-'}`,
      size: 9,
      gapBefore: 14,
    });
    if (inst.settings?.receiptFooter) {
      lines.push({ text: inst.settings.receiptFooter, size: 8, gapBefore: 10 });
    }
    lines.push({ text: 'Computer generated receipt.', size: 7, gapBefore: 6 });
    return { name: `${p.receipt.receiptNo}.pdf`, data: buildPdf(lines) };
  }

  // ------------------------------------------------------------------- void

  /** SA: galat entry ko void karna. Refund wale payment ya band cash din par nahi. */
  async void(ctx: AccessContext, id: string, reason: string, rid?: string) {
    const p0 = await this.findScoped(ctx, id);
    if (!isFeeStaff(ctx)) throw ApiError.notFound('Payment not found');
    const tz = await this.timezone(ctx.instituteId);
    await this.prisma.$transaction(async (tx) => {
      const acc = await lockAccount(tx, p0.feeAccountId);
      const p = await tx.payment.findUniqueOrThrow({
        where: { id },
        select: {
          status: true,
          amount: true,
          mode: true,
          receivedAt: true,
          allocations: { select: { installmentId: true, amount: true } },
          refunds: { where: { status: { not: 'rejected' } }, select: { id: true } },
        },
      });
      if (p.status !== 'success') {
        throw ApiError.unprocessable('PAYMENT_NOT_VOIDABLE', `Payment is ${p.status}`);
      }
      if (p.refunds.length) {
        throw ApiError.unprocessable(
          'PAYMENT_HAS_REFUND',
          'Payment has a refund; it cannot be voided',
        );
      }
      if (acc.status !== 'open' && acc.status !== 'settled') {
        throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
      }
      const day = localYmd(tz, p.receivedAt);
      if (p.mode === 'cash' && (await this.cashDayClosed(tx, acc.branchId, day))) {
        throw ApiError.unprocessable('CASH_DAY_CLOSED', `Cash for ${day} is already closed`);
      }
      await unallocate(tx, p.allocations);
      const after = await changePaid(tx, acc, p.amount.neg());
      await tx.payment.update({
        where: { id },
        data: {
          status: 'voided',
          voidedById: ctx.userId,
          voidedAt: new Date(),
          voidReason: reason,
        },
      });
      await this.audit.log(
        {
          action: 'payment.voided',
          entityType: 'payment',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: { status: 'success', amount: fmt(p.amount) },
          after: { status: 'voided', reason, balance: fmt(after.balance) },
          requestId: rid,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }

  // ---------------------------------------------------------------- refunds

  async requestRefund(ctx: AccessContext, paymentId: string, dto: CreateRefundDto, rid?: string) {
    const p0 = await this.findScoped(ctx, paymentId);
    if (!isFeeStaff(ctx)) throw ApiError.notFound('Payment not found');
    const amount = money(dto.amount);
    let refundId: string;
    try {
      refundId = await this.prisma.$transaction(async (tx) => {
        await lockAccount(tx, p0.feeAccountId);
        const p = await tx.payment.findUniqueOrThrow({
          where: { id: paymentId },
          select: {
            status: true,
            amount: true,
            branchId: true,
            refunds: { select: { amount: true, status: true } },
          },
        });
        if (p.status !== 'success') {
          throw ApiError.unprocessable('PAYMENT_NOT_REFUNDABLE', `Payment is ${p.status}`);
        }
        if (p.refunds.some((r) => r.status === 'requested' || r.status === 'approved')) {
          throw ApiError.conflict(
            'REFUND_ALREADY_OPEN',
            'A refund for this payment is already in progress',
          );
        }
        const refunded = sumMoney(
          p.refunds.filter((r) => r.status === 'paid').map((r) => r.amount),
        );
        const left = p.amount.sub(refunded);
        if (amount.gt(left)) {
          throw ApiError.unprocessable(
            'REFUND_EXCEEDS_PAYMENT',
            `Refund ${fmt(amount)} is more than the refundable ${fmt(left)}`,
          );
        }
        const r = await tx.refund.create({
          data: { paymentId, amount, reason: dto.reason, requestedById: ctx.userId },
          select: { id: true },
        });
        await this.notify.send(tx, {
          template: 'refund.approval_pending',
          vars: { amount: fmt(amount), reason: dto.reason },
          instituteId: ctx.instituteId,
          branchId: p.branchId,
          to: { roles: ['super_admin'] },
          data: { refundId: r.id, paymentId },
          excludeUserId: ctx.userId,
        });
        await this.audit.log(
          {
            action: 'refund.requested',
            entityType: 'refund',
            entityId: r.id,
            instituteId: ctx.instituteId,
            branchId: p.branchId,
            actorUserId: ctx.userId,
            after: { paymentId, amount: fmt(amount), reason: dto.reason },
            requestId: rid,
          },
          tx,
        );
        return r.id;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw ApiError.conflict(
          'REFUND_ALREADY_OPEN',
          'A refund for this payment is already in progress',
        );
      }
      throw e;
    }
    return this.getRefund(ctx, refundId);
  }

  private refundWhere(ctx: AccessContext): Prisma.RefundWhereInput {
    return {
      payment: {
        instituteId: ctx.instituteId,
        branchId: branchIdsWhere(ctx),
      },
    };
  }

  private readonly refundSelect = {
    id: true,
    amount: true,
    reason: true,
    status: true,
    paidAt: true,
    createdAt: true,
    updatedAt: true,
    requestedBy: { select: { id: true, email: true, phone: true } },
    approvedBy: { select: { id: true, email: true, phone: true } },
    payment: {
      select: {
        id: true,
        branchId: true,
        feeAccountId: true,
        amount: true,
        mode: true,
        receivedAt: true,
        receipt: { select: { receiptNo: true } },
        student: { select: { userId: true, fullName: true, studentCode: true, photoFileId: true } },
      },
    },
  } satisfies Prisma.RefundSelect;

  private refundView(r: Prisma.RefundGetPayload<{ select: PaymentsService['refundSelect'] }>) {
    return {
      ...r,
      amount: fmt(r.amount),
      payment: {
        ...r.payment,
        amount: fmt(r.payment.amount),
        receipt: undefined,
        receiptNo: r.payment.receipt?.receiptNo ?? null,
      },
    };
  }

  async getRefund(ctx: AccessContext, id: string) {
    const r = await this.prisma.refund.findFirst({
      where: { AND: [this.refundWhere(ctx), { id }] },
      select: this.refundSelect,
    });
    if (!r) throw ApiError.notFound('Refund not found');
    return this.refundView(r);
  }

  async listRefunds(ctx: AccessContext, q: RefundListQueryDto) {
    await this.assertBranch(ctx, q.branchId);
    const where: Prisma.RefundWhereInput = {
      AND: [
        this.refundWhere(ctx),
        q.branchId ? { payment: { branchId: q.branchId } } : {},
        q.status ? { status: q.status } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.refund.findMany({
        where,
        select: this.refundSelect,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.refund.count({ where }),
    ]);
    return paged(
      rows.map((r) => this.refundView(r)),
      total,
      q,
    );
  }

  /** approve: requested -> approved · reject: requested/approved -> rejected · paid: approved -> paid */
  async decideRefund(
    ctx: AccessContext,
    id: string,
    action: 'approve' | 'reject' | 'paid',
    reason?: string,
    rid?: string,
  ) {
    const r0 = await this.getRefund(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const acc = await lockAccount(tx, r0.payment.feeAccountId);
      const r = await tx.refund.findUniqueOrThrow({
        where: { id },
        select: { status: true, amount: true, paymentId: true },
      });
      const allowed = {
        approve: ['requested'],
        reject: ['requested', 'approved'],
        paid: ['approved'],
      }[action];
      if (!allowed.includes(r.status)) {
        throw ApiError.unprocessable('REFUND_INVALID_STATE', `Refund is ${r.status}`);
      }
      let extra: Record<string, unknown> = {};
      if (action === 'approve') {
        await tx.refund.update({
          where: { id },
          data: { status: 'approved', approvedById: ctx.userId },
        });
      } else if (action === 'reject') {
        await tx.refund.update({
          where: { id },
          data: { status: 'rejected', approvedById: ctx.userId },
        });
      } else {
        if (acc.paidAmount.lt(r.amount)) {
          throw ApiError.unprocessable(
            'REFUND_EXCEEDS_PAID',
            'Refund is more than the paid amount',
          );
        }
        await this.reverseForRefund(tx, r.paymentId, r.amount);
        const dropped = acc.enrollment.status !== 'active';
        const after = await changePaid(tx, acc, r.amount.neg(), dropped ? 'refunded' : undefined);
        await tx.refund.update({ where: { id }, data: { status: 'paid', paidAt: new Date() } });
        extra = { balance: fmt(after.balance), accountStatus: dropped ? 'refunded' : undefined };
      }
      await this.audit.log(
        {
          action: `refund.${action === 'paid' ? 'paid' : `${action}d`}`,
          entityType: 'refund',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: { status: r.status },
          after: { amount: fmt(r.amount), reason, ...extra },
          requestId: rid,
        },
        tx,
      );
    });
    return this.getRefund(ctx, id);
  }

  /**
   * Refund ka paisa EMI se wapas: payment ki allocations mein aakhri EMI se pichhe ki taraf,
   * pehle ho chuke refunds ko ghata kar.
   */
  private async reverseForRefund(tx: Tx, paymentId: string, amount: Money) {
    const [allocs, done] = await Promise.all([
      tx.paymentAllocation.findMany({
        where: { paymentId },
        select: {
          installmentId: true,
          amount: true,
          installment: { select: { dueDate: true, seq: true } },
        },
      }),
      tx.refund.aggregate({ where: { paymentId, status: 'paid' }, _sum: { amount: true } }),
    ]);
    allocs.sort(
      (a, b) =>
        b.installment.dueDate.getTime() - a.installment.dueDate.getTime() ||
        b.installment.seq - a.installment.seq,
    );
    let skip = done._sum.amount ?? money(0);
    let left = amount;
    const parts: { installmentId: string; amount: Money }[] = [];
    for (const a of allocs) {
      let avail = a.amount;
      const s = minMoney(skip, avail);
      skip = skip.sub(s);
      avail = avail.sub(s);
      if (avail.lte(0) || left.lte(0)) continue;
      const take = minMoney(avail, left);
      parts.push({ installmentId: a.installmentId, amount: take });
      left = left.sub(take);
    }
    if (left.gt(0)) throw new Error('Refund exceeds payment allocations');
    await unallocate(tx, parts);
  }

  // ------------------------------------------------------------ cash closing

  private async expectedCashIn(
    tx: Tx | PrismaService,
    instituteId: string,
    branchId: string,
    tz: string,
    day: string,
  ) {
    const { start, end } = localDayRange(tz, day);
    const [inSum, outSum] = await Promise.all([
      tx.payment.aggregate({
        where: {
          instituteId,
          branchId,
          mode: 'cash',
          status: 'success',
          receivedAt: { gte: start, lt: end },
        },
        _sum: { amount: true },
        _count: true,
      }),
      tx.refund.aggregate({
        where: {
          status: 'paid',
          paidAt: { gte: start, lt: end },
          payment: { instituteId, branchId, mode: 'cash' },
        },
        _sum: { amount: true },
      }),
    ]);
    const collected = inSum._sum.amount ?? money(0);
    const refunded = outSum._sum.amount ?? money(0);
    return { collected, refunded, count: inSum._count, expected: collected.sub(refunded) };
  }

  private async resolveDay(ctx: AccessContext, branchId: string, day?: string) {
    await this.assertBranch(ctx, branchId);
    const tz = await this.timezone(ctx.instituteId);
    const today = localYmd(tz);
    const d = day ?? today;
    if (d > today)
      throw ApiError.unprocessable('FUTURE_DATE', 'Business date cannot be in the future');
    return { tz, day: d };
  }

  async expectedCash(ctx: AccessContext, branchId: string, day?: string) {
    const r = await this.resolveDay(ctx, branchId, day);
    const e = await this.expectedCashIn(this.prisma, ctx.instituteId, branchId, r.tz, r.day);
    const closing = await this.prisma.cashClosing.findUnique({
      where: { branchId_businessDate: { branchId, businessDate: parseYmd(r.day) } },
      select: CLOSING_SELECT,
    });
    return {
      branchId,
      businessDate: r.day,
      cashPayments: e.count,
      cashCollected: fmt(e.collected),
      cashRefunded: fmt(e.refunded),
      expectedCash: fmt(e.expected),
      closing: closing ? closingView(closing) : null,
    };
  }

  async closeCash(ctx: AccessContext, dto: CreateCashClosingDto, rid?: string) {
    const r = await this.resolveDay(ctx, dto.branchId, dto.businessDate);
    const counted = money(dto.countedCash);
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const e = await this.expectedCashIn(tx, ctx.instituteId, dto.branchId, r.tz, r.day);
        if (e.expected.lt(0)) {
          throw ApiError.unprocessable(
            'NEGATIVE_EXPECTED_CASH',
            'Cash refunds exceed cash collected for this day',
          );
        }
        const c = await tx.cashClosing.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: dto.branchId,
            businessDate: parseYmd(r.day),
            expectedCash: e.expected,
            countedCash: counted,
            note: dto.note ?? null,
            closedById: ctx.userId,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: 'cash.closed',
            entityType: 'cash_closing',
            entityId: c.id,
            instituteId: ctx.instituteId,
            branchId: dto.branchId,
            actorUserId: ctx.userId,
            after: {
              businessDate: r.day,
              expected: fmt(e.expected),
              counted: fmt(counted),
              difference: fmt(counted.sub(e.expected)),
            },
            requestId: rid,
          },
          tx,
        );
        return c.id;
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        throw ApiError.conflict('CASH_ALREADY_CLOSED', `Cash for ${r.day} is already closed`);
      }
      throw e;
    }
    const c = await this.prisma.cashClosing.findUniqueOrThrow({
      where: { id },
      select: CLOSING_SELECT,
    });
    return closingView(c);
  }

  async listClosings(ctx: AccessContext, q: CashClosingListQueryDto) {
    await this.assertBranch(ctx, q.branchId);
    const businessDate: Prisma.DateTimeFilter = {};
    if (q.from) businessDate.gte = parseYmd(q.from);
    if (q.to) businessDate.lte = parseYmd(q.to);
    const where: Prisma.CashClosingWhereInput = {
      instituteId: ctx.instituteId,
      AND: [
        { branchId: branchIdsWhere(ctx) },
        q.branchId ? { branchId: q.branchId } : {},
        q.from || q.to ? { businessDate } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.cashClosing.findMany({
        where,
        select: CLOSING_SELECT,
        orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.cashClosing.count({ where }),
    ]);
    return paged(rows.map(closingView), total, q);
  }
}

const CLOSING_SELECT = {
  id: true,
  branchId: true,
  businessDate: true,
  expectedCash: true,
  countedCash: true,
  note: true,
  createdAt: true,
  closedBy: { select: { id: true, email: true, phone: true } },
} satisfies Prisma.CashClosingSelect;

function closingView(c: Prisma.CashClosingGetPayload<{ select: typeof CLOSING_SELECT }>) {
  return {
    ...c,
    businessDate: ymd(c.businessDate),
    expectedCash: fmt(c.expectedCash),
    countedCash: fmt(c.countedCash),
    difference: fmt(c.countedCash.sub(c.expectedCash)),
  };
}
