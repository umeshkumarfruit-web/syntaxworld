import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { today } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type {
  ApplyDiscountDto,
  DiscountInputDto,
  DiscountListQueryDto,
  DuesQueryDto,
  FeeAccountListQueryDto,
  RescheduleInstallmentDto,
  RestructureScheduleDto,
} from './fees.dto';
import {
  addDays,
  daysBetween,
  fmt,
  minMoney,
  money,
  type Money,
  parseYmd,
  round2,
  ZERO,
  ymd,
} from './money';

type Tx = Prisma.TransactionClient;

/** In EMI ka paisa abhi baaki hai */
const UNPAID: Prisma.EnumInstallmentStatusFilter = { in: ['pending', 'partial', 'overdue'] };

/**
 * Fee account kaun dekh sakta hai:
 *  staff (fees.plans.read: SA/BA) -> scope ki branches · student -> sirf apne
 */
export function isFeeStaff(ctx: AccessContext): boolean {
  return ctx.permissions.has('fees.plans.read');
}

export function feeAccountScopeWhere(ctx: AccessContext): Prisma.StudentFeeAccountWhereInput {
  const base: Prisma.StudentFeeAccountWhereInput = { instituteId: ctx.instituteId };
  if (isFeeStaff(ctx)) return { ...base, branchId: branchIdsWhere(ctx) };
  return { ...base, enrollment: { is: { studentId: ctx.userId } } };
}

/** DB mein status 'pending' ho par date nikal gayi ho -> 'overdue' dikhao (koi cron nahi chahiye) */
function effectiveStatus(i: { status: string; dueDate: Date; amountPaid: Money }, t: Date): string {
  if (i.status === 'paid' || i.status === 'waived') return i.status;
  if (i.dueDate < t) return 'overdue';
  return i.amountPaid.gt(0) ? 'partial' : 'pending';
}

const INSTALLMENT_SELECT = {
  id: true,
  seq: true,
  dueDate: true,
  amountDue: true,
  amountPaid: true,
  status: true,
} satisfies Prisma.FeeInstallmentSelect;

type InstallmentRow = Prisma.FeeInstallmentGetPayload<{ select: typeof INSTALLMENT_SELECT }>;

function installmentView(i: InstallmentRow, t: Date) {
  const status = effectiveStatus(i, t);
  return {
    id: i.id,
    seq: i.seq,
    dueDate: ymd(i.dueDate),
    amountDue: fmt(i.amountDue),
    amountPaid: fmt(i.amountPaid),
    remaining: fmt(i.amountDue.sub(i.amountPaid)),
    status,
    daysOverdue: status === 'overdue' ? daysBetween(i.dueDate, t) : 0,
  };
}

const ACCOUNT_LIST_SELECT = {
  id: true,
  status: true,
  grossAmount: true,
  discountAmount: true,
  netAmount: true,
  paidAmount: true,
  balanceAmount: true,
  createdAt: true,
  branch: { select: { id: true, code: true } },
  feePlan: { select: { id: true, name: true } },
  enrollment: {
    select: {
      id: true,
      status: true,
      batch: { select: { id: true, code: true, name: true } },
      student: { select: { userId: true, studentCode: true, fullName: true, photoFileId: true } },
    },
  },
  installments: {
    where: { status: UNPAID },
    select: INSTALLMENT_SELECT,
    orderBy: { seq: 'asc' },
  },
} satisfies Prisma.StudentFeeAccountSelect;

type AccountListRow = Prisma.StudentFeeAccountGetPayload<{ select: typeof ACCOUNT_LIST_SELECT }>;

function accountSummaryView(a: AccountListRow, t: Date) {
  const next = a.installments[0];
  return {
    id: a.id,
    status: a.status,
    branch: a.branch,
    feePlan: a.feePlan,
    enrollment: { id: a.enrollment.id, status: a.enrollment.status },
    batch: a.enrollment.batch,
    student: {
      id: a.enrollment.student.userId,
      studentCode: a.enrollment.student.studentCode,
      fullName: a.enrollment.student.fullName,
      photoFileId: a.enrollment.student.photoFileId,
    },
    grossAmount: fmt(a.grossAmount),
    discountAmount: fmt(a.discountAmount),
    netAmount: fmt(a.netAmount),
    paidAmount: fmt(a.paidAmount),
    balanceAmount: fmt(a.balanceAmount),
    nextDue: next
      ? {
          seq: next.seq,
          dueDate: ymd(next.dueDate),
          amountDue: fmt(next.amountDue.sub(next.amountPaid)),
        }
      : null,
    overdueCount: a.installments.filter((i) => i.dueDate < t).length,
    createdAt: a.createdAt,
  };
}

const ACCOUNT_DETAIL_SELECT = {
  ...ACCOUNT_LIST_SELECT,
  installments: { select: INSTALLMENT_SELECT, orderBy: { seq: 'asc' } },
  discounts: {
    select: {
      id: true,
      kind: true,
      value: true,
      amount: true,
      reason: true,
      status: true,
      appliedById: true,
      approvedById: true,
      createdAt: true,
      decidedAt: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  payments: {
    select: {
      id: true,
      amount: true,
      mode: true,
      status: true,
      receivedAt: true,
      upiReference: true,
      gatewayPayId: true,
      receipt: { select: { receiptNo: true } },
    },
    orderBy: { receivedAt: 'asc' },
  },
} satisfies Prisma.StudentFeeAccountSelect;

type AccountDetailRow = Prisma.StudentFeeAccountGetPayload<{
  select: typeof ACCOUNT_DETAIL_SELECT;
}>;

function accountDetailView(a: AccountDetailRow, t: Date) {
  const unpaid = a.installments.filter((i) => i.status !== 'paid' && i.status !== 'waived');
  return {
    ...accountSummaryView({ ...a, installments: unpaid }, t),
    installments: a.installments.map((i) => installmentView(i, t)),
    discounts: a.discounts.map((d) => ({
      ...d,
      value: fmt(d.value),
      amount: fmt(d.amount),
    })),
    payments: a.payments.map((p) => ({
      id: p.id,
      amount: fmt(p.amount),
      mode: p.mode,
      status: p.status,
      receivedAt: p.receivedAt,
      upiReference: p.upiReference,
      gatewayPaymentId: p.gatewayPayId,
      receiptNo: p.receipt?.receiptNo ?? null,
    })),
  };
}

/**
 * Student fee account: fee plan ka EMI template enrollment ke waqt copy hota hai
 * (baad mein plan badle toh is student ka schedule nahi badalta).
 *
 * Paise ke niyam (DB CHECK bhi yahi rokta hai):
 *   net = gross - discount · balance = net - paid · balance >= 0
 *   har EMI: 0 <= amountPaid <= amountDue
 */
@Injectable()
export class FeeAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notify: NotificationsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ------------------------------------------------------------------ create

  /**
   * Enrollment ke transaction ke andar chalta hai. Plan active ho, batch ke course ka ho,
   * aur enrollment ka pehle se account na ho.
   */
  async createInTx(
    tx: Tx,
    ctx: AccessContext,
    input: {
      enrollmentId: string;
      branchId: string;
      batchId: string;
      feePlanId: string;
      scheduleFrom: Date;
    },
    requestId?: string,
  ): Promise<string> {
    const plan = await tx.feePlan.findFirst({
      where: {
        id: input.feePlanId,
        instituteId: ctx.instituteId,
        isActive: true,
        course: { deletedAt: null },
      },
      select: {
        id: true,
        courseId: true,
        totalAmount: true,
        installments: { orderBy: { seq: 'asc' } },
      },
    });
    if (!plan) throw ApiError.notFound('Fee plan not found');
    const linked = await tx.batchCourse.findUnique({
      where: { batchId_courseId: { batchId: input.batchId, courseId: plan.courseId } },
    });
    if (!linked) {
      throw ApiError.unprocessable(
        'FEE_PLAN_COURSE_MISMATCH',
        "This fee plan is for a course that is not part of the student's batch",
      );
    }
    const exists = await tx.studentFeeAccount.findUnique({
      where: { enrollmentId: input.enrollmentId },
      select: { id: true },
    });
    if (exists) {
      throw ApiError.conflict('FEE_ACCOUNT_EXISTS', 'This enrollment already has a fee account');
    }
    const acc = await tx.studentFeeAccount.create({
      data: {
        instituteId: ctx.instituteId,
        branchId: input.branchId,
        enrollmentId: input.enrollmentId,
        feePlanId: plan.id,
        grossAmount: plan.totalAmount,
        netAmount: plan.totalAmount,
        balanceAmount: plan.totalAmount,
        installments: {
          create: plan.installments.map((i) => ({
            seq: i.seq,
            dueDate: addDays(input.scheduleFrom, i.dueAfterDays),
            amountDue: i.amount,
          })),
        },
      },
      select: { id: true },
    });
    await this.audit.log(
      {
        action: 'fee_account.created',
        entityType: 'fee_account',
        entityId: acc.id,
        instituteId: ctx.instituteId,
        branchId: input.branchId,
        actorUserId: ctx.userId,
        after: {
          enrollmentId: input.enrollmentId,
          feePlanId: plan.id,
          grossAmount: fmt(plan.totalAmount),
          installments: plan.installments.length,
          scheduleFrom: ymd(input.scheduleFrom),
        },
        requestId,
      },
      tx,
    );
    return acc.id;
  }

  // --------------------------------------------------------------- discounts

  /** Account row lock + taaza values (transaction ke andar) */
  private async lockAccount(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM student_fee_accounts WHERE id = ${id}::uuid FOR UPDATE`;
    return tx.studentFeeAccount.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        instituteId: true,
        branchId: true,
        status: true,
        grossAmount: true,
        discountAmount: true,
        balanceAmount: true,
      },
    });
  }

  /**
   * Approved discount ka asar: aakhri EMI se pichhe ki taraf kam karo (jo EMI pehle due hain
   * woh waise hi rahein). EMI kabhi amountPaid se neeche nahi jaati.
   */
  private async applyApprovedAmount(tx: Tx, accountId: string, amount: Money) {
    const items = await tx.feeInstallment.findMany({
      where: { feeAccountId: accountId, status: UNPAID },
      select: INSTALLMENT_SELECT,
      orderBy: { seq: 'desc' },
    });
    let left = amount;
    for (const i of items) {
      if (left.lte(0)) break;
      const open = i.amountDue.sub(i.amountPaid);
      if (open.lte(0)) continue;
      const cut = minMoney(open, left);
      const newDue = i.amountDue.sub(cut);
      const closed = newDue.eq(i.amountPaid);
      await tx.feeInstallment.update({
        where: { id: i.id },
        data: {
          amountDue: newDue,
          ...(closed ? { status: i.amountPaid.gt(0) ? 'paid' : 'waived' } : {}),
        },
      });
      left = left.sub(cut);
    }
    if (left.gt(0)) {
      // balance check pehle ho chuka hai - yahan aana matlab data mein gadbad
      throw new Error(`Discount could not be spread over installments (left ${fmt(left)})`);
    }
    const acc = await tx.studentFeeAccount.findUniqueOrThrow({
      where: { id: accountId },
      select: { discountAmount: true, netAmount: true, balanceAmount: true },
    });
    const balance = acc.balanceAmount.sub(amount);
    await tx.studentFeeAccount.update({
      where: { id: accountId },
      data: {
        discountAmount: acc.discountAmount.add(amount),
        netAmount: acc.netAmount.sub(amount),
        balanceAmount: balance,
        ...(balance.eq(0) ? { status: 'settled' } : {}),
      },
    });
  }

  private discountAmountFor(gross: Money, d: DiscountInputDto): Money {
    if (d.kind === 'percent') {
      if (d.value > 100) {
        throw ApiError.unprocessable('INVALID_DISCOUNT', 'Percent discount cannot exceed 100', [
          { field: 'value', issue: 'max', limit: '100' },
        ]);
      }
      return round2(gross.mul(money(d.value)).div(100));
    }
    return money(d.value);
  }

  /**
   * Discount ke niyam (docs/06):
   *  - fees.discount.approve wala (SA): koi bhi discount, turant approved
   *  - baaki (BA): kul discount <= institute ki limit (default 20%) toh turant approved.
   *    Zyada ho toh 422 DISCOUNT_LIMIT_EXCEEDED, ya requestApproval=true par pending (SA decide karega)
   *  - discount kabhi baaki fees (balance) se zyada nahi
   */
  async applyDiscountInTx(
    tx: Tx,
    ctx: AccessContext,
    accountId: string,
    dto: ApplyDiscountDto,
    requestId?: string,
  ) {
    const acc = await this.lockAccount(tx, accountId);
    if (acc.status !== 'open') {
      throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
    }
    const amount = this.discountAmountFor(acc.grossAmount, dto);
    if (amount.lte(0)) {
      throw ApiError.unprocessable('INVALID_DISCOUNT', 'Discount amount must be more than 0');
    }
    if (amount.gt(acc.balanceAmount)) {
      throw ApiError.unprocessable(
        'DISCOUNT_EXCEEDS_BALANCE',
        `Discount ${fmt(amount)} is more than the pending fees ${fmt(acc.balanceAmount)}`,
        [{ field: 'value', issue: 'max', limit: fmt(acc.balanceAmount) }],
      );
    }
    const canApprove = ctx.permissions.has('fees.discount.approve');
    let status: 'approved' | 'pending' = 'approved';
    if (!canApprove) {
      const settings = await tx.instituteSettings.findUnique({
        where: { instituteId: ctx.instituteId },
        select: { branchAdminMaxDiscountPct: true },
      });
      const maxPct = settings?.branchAdminMaxDiscountPct ?? money(20);
      const totalPct = acc.grossAmount.gt(0)
        ? acc.discountAmount.add(amount).mul(100).div(acc.grossAmount)
        : ZERO;
      if (totalPct.gt(maxPct)) {
        if (!dto.requestApproval) {
          throw ApiError.unprocessable(
            'DISCOUNT_LIMIT_EXCEEDED',
            `You can give at most ${fmt(maxPct)}% total discount. Send with requestApproval: true for Super Admin approval.`,
            [{ field: 'value', issue: 'max', limit: fmt(maxPct) }],
          );
        }
        status = 'pending';
      }
    }
    const pending = await tx.discount.findFirst({
      where: { feeAccountId: accountId, status: 'pending' },
      select: { id: true },
    });
    if (pending && status === 'pending') {
      throw ApiError.conflict(
        'DISCOUNT_PENDING',
        'Another discount on this account is already waiting for approval',
      );
    }
    const now = new Date();
    const d = await tx.discount.create({
      data: {
        feeAccountId: accountId,
        kind: dto.kind,
        value: money(dto.value),
        amount,
        reason: dto.reason,
        appliedById: ctx.userId,
        status,
        approvedById: status === 'approved' && canApprove ? ctx.userId : null,
        decidedAt: status === 'approved' ? now : null,
      },
      select: { id: true },
    });
    if (status === 'approved') await this.applyApprovedAmount(tx, accountId, amount);
    else {
      await this.notify.send(tx, {
        template: 'discount.approval_pending',
        vars: { amount: fmt(amount) },
        instituteId: ctx.instituteId,
        branchId: acc.branchId,
        to: { roles: ['super_admin'] },
        data: { discountId: d.id, feeAccountId: accountId },
        excludeUserId: ctx.userId,
      });
    }
    await this.audit.log(
      {
        action: status === 'approved' ? 'discount.applied' : 'discount.requested',
        entityType: 'discount',
        entityId: d.id,
        instituteId: ctx.instituteId,
        branchId: acc.branchId,
        actorUserId: ctx.userId,
        before: { discountAmount: fmt(acc.discountAmount), balance: fmt(acc.balanceAmount) },
        after: {
          feeAccountId: accountId,
          kind: dto.kind,
          value: money(dto.value).toFixed(2),
          amount: fmt(amount),
          reason: dto.reason,
          status,
        },
        requestId,
      },
      tx,
    );
    return { id: d.id, status, amount: fmt(amount) };
  }

  async applyDiscount(ctx: AccessContext, accountId: string, dto: ApplyDiscountDto, rid?: string) {
    await this.getScopedRow(ctx, accountId, true);
    try {
      const d = await this.prisma.$transaction((tx) =>
        this.applyDiscountInTx(tx, ctx, accountId, dto, rid),
      );
      return { discount: d, account: await this.get(ctx, accountId) };
    } catch (e) {
      // do request ek saath -> partial unique index
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict(
          'DISCOUNT_PENDING',
          'Another discount on this account is already waiting for approval',
        );
      }
      throw e;
    }
  }

  private async getScopedDiscount(ctx: AccessContext, id: string) {
    const d = await this.prisma.discount.findFirst({
      where: { id, feeAccount: feeAccountScopeWhere(ctx) },
      select: { id: true, feeAccountId: true, amount: true, status: true, appliedById: true },
    });
    if (!d) throw ApiError.notFound('Discount not found');
    return d;
  }

  async listDiscounts(ctx: AccessContext, q: DiscountListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: q.branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
    }
    const where: Prisma.DiscountWhereInput = {
      feeAccount: {
        AND: [feeAccountScopeWhere(ctx), q.branchId ? { branchId: q.branchId } : {}],
      },
      ...(q.status ? { status: q.status } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.discount.findMany({
        where,
        select: {
          id: true,
          kind: true,
          value: true,
          amount: true,
          reason: true,
          status: true,
          createdAt: true,
          decidedAt: true,
          appliedById: true,
          approvedById: true,
          feeAccount: {
            select: {
              id: true,
              branchId: true,
              grossAmount: true,
              balanceAmount: true,
              enrollment: {
                select: {
                  student: {
                    select: { userId: true, studentCode: true, fullName: true, photoFileId: true },
                  },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.discount.count({ where }),
    ]);
    return paged(
      rows.map((d) => ({
        id: d.id,
        kind: d.kind,
        value: fmt(d.value),
        amount: fmt(d.amount),
        reason: d.reason,
        status: d.status,
        createdAt: d.createdAt,
        decidedAt: d.decidedAt,
        appliedById: d.appliedById,
        approvedById: d.approvedById,
        feeAccount: {
          id: d.feeAccount.id,
          branchId: d.feeAccount.branchId,
          grossAmount: fmt(d.feeAccount.grossAmount),
          balanceAmount: fmt(d.feeAccount.balanceAmount),
        },
        student: {
          id: d.feeAccount.enrollment.student.userId,
          studentCode: d.feeAccount.enrollment.student.studentCode,
          fullName: d.feeAccount.enrollment.student.fullName,
          photoFileId: d.feeAccount.enrollment.student.photoFileId,
        },
      })),
      total,
      q,
    );
  }

  /** SA: pending discount approve. Approve ke waqt balance dobara check hota hai. */
  async approveDiscount(ctx: AccessContext, id: string, requestId?: string) {
    const d = await this.getScopedDiscount(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const acc = await this.lockAccount(tx, d.feeAccountId);
      const fresh = await tx.discount.findUniqueOrThrow({
        where: { id },
        select: { status: true, amount: true },
      });
      if (fresh.status !== 'pending') {
        throw ApiError.unprocessable('DISCOUNT_ALREADY_DECIDED', `Discount is ${fresh.status}`);
      }
      if (acc.status !== 'open') {
        throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
      }
      if (fresh.amount.gt(acc.balanceAmount)) {
        throw ApiError.unprocessable(
          'DISCOUNT_EXCEEDS_BALANCE',
          `Discount ${fmt(fresh.amount)} is more than the pending fees ${fmt(acc.balanceAmount)}`,
        );
      }
      await tx.discount.update({
        where: { id },
        data: { status: 'approved', approvedById: ctx.userId, decidedAt: new Date() },
      });
      await this.applyApprovedAmount(tx, d.feeAccountId, fresh.amount);
      await this.audit.log(
        {
          action: 'discount.approved',
          entityType: 'discount',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: { status: 'pending', balance: fmt(acc.balanceAmount) },
          after: { status: 'approved', amount: fmt(fresh.amount) },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, d.feeAccountId);
  }

  async rejectDiscount(ctx: AccessContext, id: string, reason: string, requestId?: string) {
    const d = await this.getScopedDiscount(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const acc = await this.lockAccount(tx, d.feeAccountId);
      const fresh = await tx.discount.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (fresh.status !== 'pending') {
        throw ApiError.unprocessable('DISCOUNT_ALREADY_DECIDED', `Discount is ${fresh.status}`);
      }
      await tx.discount.update({
        where: { id },
        data: { status: 'rejected', approvedById: ctx.userId, decidedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'discount.rejected',
          entityType: 'discount',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: { status: 'pending' },
          after: { status: 'rejected', reason },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, d.feeAccountId);
  }

  // -------------------------------------------------------------- reschedule

  /** EMI ki due date sirf aage. Reason audit log mein. */
  async reschedule(
    ctx: AccessContext,
    installmentId: string,
    dto: RescheduleInstallmentDto,
    requestId?: string,
  ) {
    const i = await this.prisma.feeInstallment.findFirst({
      where: { id: installmentId, feeAccount: feeAccountScopeWhere(ctx) },
      select: { ...INSTALLMENT_SELECT, feeAccountId: true },
    });
    if (!i) throw ApiError.notFound('Installment not found');
    const newDate = parseYmd(dto.dueDate);
    await this.prisma.$transaction(async (tx) => {
      const acc = await this.lockAccount(tx, i.feeAccountId);
      const fresh = await tx.feeInstallment.findUniqueOrThrow({
        where: { id: installmentId },
        select: INSTALLMENT_SELECT,
      });
      if (acc.status !== 'open') {
        throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
      }
      if (fresh.status === 'paid' || fresh.status === 'waived') {
        throw ApiError.unprocessable(
          'INSTALLMENT_CLOSED',
          `Installment is already ${fresh.status}`,
        );
      }
      if (newDate <= fresh.dueDate) {
        throw ApiError.unprocessable(
          'RESCHEDULE_BACKWARD',
          `New due date must be after ${ymd(fresh.dueDate)}`,
          [{ field: 'dueDate', issue: 'min', limit: ymd(addDays(fresh.dueDate, 1)) }],
        );
      }
      await tx.feeInstallment.update({
        where: { id: installmentId },
        data: {
          dueDate: newDate,
          // purana 'overdue' flag hatao; asli status date se nikalta hai
          status: fresh.amountPaid.gt(0) ? 'partial' : 'pending',
        },
      });
      await this.audit.log(
        {
          action: 'fee_installment.rescheduled',
          entityType: 'fee_installment',
          entityId: installmentId,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: { seq: fresh.seq, dueDate: ymd(fresh.dueDate) },
          after: { seq: fresh.seq, dueDate: dto.dueDate, reason: dto.reason },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, i.feeAccountId);
  }

  /**
   * Ek student ke liye bachi hui EMI badlo: kitni EMI, kitna amount, kab.
   * Jama paisa nahi chhuta: poori bhari EMI waisi; aadhi bhari EMI ko jitna jama hai utne par band
   * karke uska baaki naye schedule mein. Naye schedule ka jod = bacha hua balance.
   */
  async restructure(
    ctx: AccessContext,
    accountId: string,
    dto: RestructureScheduleDto,
    requestId?: string,
  ) {
    await this.getScopedRow(ctx, accountId, true);
    const items = dto.installments.map((x) => ({
      dueDate: parseYmd(x.dueDate),
      amount: money(x.amount),
    }));
    for (let k = 1; k < items.length; k++) {
      if (items[k].dueDate < items[k - 1].dueDate) {
        throw ApiError.unprocessable('INVALID_INSTALLMENTS', 'Due dates must be in order', [
          { field: 'installments', issue: 'order', index: k },
        ]);
      }
    }
    const t = today();
    if (items[0].dueDate < t) {
      throw ApiError.unprocessable('RESCHEDULE_BACKWARD', `Due dates cannot be before ${ymd(t)}`, [
        { field: 'installments', issue: 'min', limit: ymd(t) },
      ]);
    }
    await this.prisma.$transaction(async (tx) => {
      const acc = await this.lockAccount(tx, accountId);
      if (acc.status !== 'open') {
        throw ApiError.unprocessable('FEE_ACCOUNT_CLOSED', `Fee account is ${acc.status}`);
      }
      const all = await tx.feeInstallment.findMany({
        where: { feeAccountId: accountId },
        select: { ...INSTALLMENT_SELECT, _count: { select: { allocations: true } } },
        orderBy: { seq: 'asc' },
      });
      const open = all.filter((i) => ['pending', 'partial', 'overdue'].includes(i.status));
      const remaining = open.reduce((s, i) => s.add(i.amountDue.sub(i.amountPaid)), ZERO);
      if (remaining.lte(0)) {
        throw ApiError.unprocessable('NOTHING_DUE', 'No pending fee left to reschedule');
      }
      const sum = items.reduce((s, i) => s.add(i.amount), ZERO);
      if (!sum.eq(remaining)) {
        throw ApiError.unprocessable(
          'INSTALLMENT_TOTAL_MISMATCH',
          `New EMIs add up to ${fmt(sum)} but the pending fee is ${fmt(remaining)}`,
          [{ field: 'installments', issue: 'sum', expected: fmt(remaining), got: fmt(sum) }],
        );
      }
      // Aadhi bhari / payment wali EMI: jitna jama utne par band. Baaki khaali EMI hata do.
      const keepIds: string[] = [];
      for (const i of open) {
        if (i.amountPaid.gt(0) || i._count.allocations > 0) {
          keepIds.push(i.id);
          await tx.feeInstallment.update({
            where: { id: i.id },
            data: { amountDue: i.amountPaid, status: i.amountPaid.gt(0) ? 'paid' : 'waived' },
          });
        }
      }
      await tx.feeInstallment.deleteMany({
        where: { id: { in: open.filter((i) => !keepIds.includes(i.id)).map((i) => i.id) } },
      });
      const lastSeq = Math.max(
        0,
        ...all.filter((i) => !open.includes(i) || keepIds.includes(i.id)).map((i) => i.seq),
      );
      await tx.feeInstallment.createMany({
        data: items.map((x, k) => ({
          feeAccountId: accountId,
          seq: lastSeq + k + 1,
          dueDate: x.dueDate,
          amountDue: x.amount,
          status: 'pending' as const,
        })),
      });
      await this.audit.log(
        {
          action: 'fee_schedule.restructured',
          entityType: 'student_fee_account',
          entityId: accountId,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          before: open.map((i) => ({
            seq: i.seq,
            dueDate: ymd(i.dueDate),
            amountDue: fmt(i.amountDue),
            amountPaid: fmt(i.amountPaid),
          })),
          after: {
            reason: dto.reason,
            installments: items.map((x) => ({ dueDate: ymd(x.dueDate), amount: fmt(x.amount) })),
          },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, accountId);
  }

  // ------------------------------------------------------------------- reads

  private async getScopedRow(ctx: AccessContext, id: string, staffOnly = false) {
    if (staffOnly && !isFeeStaff(ctx)) throw ApiError.notFound('Fee account not found');
    const a = await this.prisma.studentFeeAccount.findFirst({
      where: { AND: [feeAccountScopeWhere(ctx), { id }] },
      select: { id: true },
    });
    if (!a) throw ApiError.notFound('Fee account not found');
    return a;
  }

  async get(ctx: AccessContext, id: string) {
    const a = await this.prisma.studentFeeAccount.findFirst({
      where: { AND: [feeAccountScopeWhere(ctx), { id }] },
      select: ACCOUNT_DETAIL_SELECT,
    });
    if (!a) throw ApiError.notFound('Fee account not found');
    return accountDetailView(a, today());
  }

  private async assertBranchFilter(ctx: AccessContext, branchId?: string) {
    if (!branchId) return;
    const b = await this.prisma.branch.findFirst({ where: { id: branchId, deletedAt: null } });
    assertBranchInScope(ctx, b);
  }

  async list(ctx: AccessContext, q: FeeAccountListQueryDto) {
    await this.assertBranchFilter(ctx, q.branchId);
    const t = today();
    const where: Prisma.StudentFeeAccountWhereInput = {
      AND: [
        feeAccountScopeWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.status ? { status: q.status } : {},
        q.batchId ? { enrollment: { is: { batchId: q.batchId } } } : {},
        q.studentId ? { enrollment: { is: { studentId: q.studentId } } } : {},
        q.overdue ? { installments: { some: { status: UNPAID, dueDate: { lt: t } } } } : {},
        q.q
          ? {
              enrollment: {
                is: {
                  student: {
                    OR: [
                      { fullName: { contains: q.q, mode: 'insensitive' } },
                      { studentCode: { contains: q.q, mode: 'insensitive' } },
                    ],
                  },
                },
              },
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentFeeAccount.findMany({
        where,
        select: ACCOUNT_LIST_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.studentFeeAccount.count({ where }),
    ]);
    return paged(
      rows.map((r) => accountSummaryView(r, t)),
      total,
      q,
    );
  }

  /** Ek student ke saare fee accounts (staff: scope ki branches; student: sirf khud) */
  async forStudent(ctx: AccessContext, studentId: string) {
    if (!isFeeStaff(ctx) && studentId !== ctx.userId) throw ApiError.notFound('Student not found');
    const s = await this.prisma.studentProfile.findFirst({
      where: { userId: studentId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true },
    });
    if (!s) throw ApiError.notFound('Student not found');
    const rows = await this.prisma.studentFeeAccount.findMany({
      where: { AND: [feeAccountScopeWhere(ctx), { enrollment: { is: { studentId } } }] },
      select: ACCOUNT_DETAIL_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    const t = today();
    return rows.map((r) => accountDetailView(r, t));
  }

  /** Student app: meri fees, EMI, discounts, payments */
  async mine(ctx: AccessContext) {
    const rows = await this.prisma.studentFeeAccount.findMany({
      where: { instituteId: ctx.instituteId, enrollment: { is: { studentId: ctx.userId } } },
      select: ACCOUNT_DETAIL_SELECT,
      orderBy: { createdAt: 'asc' },
    });
    const t = today();
    // Phase 9: kis branch par online payment chalu hai (branch ka active Razorpay account)
    const live = this.config.get('PAYMENTS_LIVE_ENABLED', { infer: true });
    const ready = new Set(
      (
        await this.prisma.paymentGatewayAccount.findMany({
          where: {
            instituteId: ctx.instituteId,
            branchId: { in: [...new Set(rows.map((r) => r.branch.id))] },
            status: 'active',
            env: { in: live ? ['test', 'live'] : ['test'] },
          },
          select: { branchId: true },
        })
      ).map((g) => g.branchId),
    );
    const accounts = rows.map((r) => ({
      ...accountDetailView(r, t),
      onlinePaymentAvailable:
        ready.has(r.branch.id) && r.status === 'open' && r.balanceAmount.gt(0),
    }));
    const totalBalance = rows.reduce((s, r) => s.add(r.balanceAmount), ZERO);
    return { totalBalance: fmt(totalBalance), accounts };
  }

  /** Due EMI list: kis student ki kaunsi EMI kab due hai / kitne din se overdue */
  async dues(ctx: AccessContext, q: DuesQueryDto) {
    await this.assertBranchFilter(ctx, q.branchId);
    const t = today();
    const dueDate: Prisma.DateTimeFilter =
      q.window === 'overdue'
        ? { lt: t }
        : q.window === 'today'
          ? { equals: t }
          : { gte: t, lt: addDays(t, q.window === 'week' ? 7 : 30) };
    const where: Prisma.FeeInstallmentWhereInput = {
      status: UNPAID,
      dueDate,
      feeAccount: {
        AND: [
          feeAccountScopeWhere(ctx),
          { status: 'open' },
          q.branchId ? { branchId: q.branchId } : {},
          q.q
            ? {
                enrollment: {
                  is: {
                    student: {
                      OR: [
                        { fullName: { contains: q.q, mode: 'insensitive' } },
                        { studentCode: { contains: q.q, mode: 'insensitive' } },
                      ],
                    },
                  },
                },
              }
            : {},
        ],
      },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.feeInstallment.findMany({
        where,
        select: {
          ...INSTALLMENT_SELECT,
          feeAccount: {
            select: {
              id: true,
              branch: { select: { id: true, code: true } },
              enrollment: {
                select: {
                  batch: { select: { id: true, code: true, name: true } },
                  student: {
                    select: {
                      userId: true,
                      studentCode: true,
                      fullName: true,
                      user: { select: { phone: true } },
                    },
                  },
                },
              },
            },
          },
        },
        orderBy: [{ dueDate: 'asc' }, { seq: 'asc' }],
        ...skipTake(q),
      }),
      this.prisma.feeInstallment.count({ where }),
    ]);
    return paged(
      rows.map((r) => {
        const st = r.feeAccount.enrollment.student;
        return {
          ...installmentView(r, t),
          feeAccountId: r.feeAccount.id,
          branch: r.feeAccount.branch,
          batch: r.feeAccount.enrollment.batch,
          student: {
            id: st.userId,
            studentCode: st.studentCode,
            fullName: st.fullName,
            phone: st.user.phone,
          },
        };
      }),
      total,
      q,
    );
  }

  /** Dashboard: kul baaki, overdue, is hafte due, is mahine collection */
  async summary(ctx: AccessContext, branchId?: string) {
    await this.assertBranchFilter(ctx, branchId);
    const t = today();
    const accWhere: Prisma.StudentFeeAccountWhereInput = {
      AND: [feeAccountScopeWhere(ctx), { status: 'open' }, branchId ? { branchId } : {}],
    };
    const instSum = (dueDate: Prisma.DateTimeFilter) =>
      this.prisma.feeInstallment.aggregate({
        where: { status: UNPAID, dueDate, feeAccount: accWhere },
        _sum: { amountDue: true, amountPaid: true },
        _count: true,
      });
    const monthStart = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1));
    const [open, overdue, week, collected] = await Promise.all([
      this.prisma.studentFeeAccount.aggregate({
        where: accWhere,
        _sum: { balanceAmount: true },
        _count: true,
      }),
      instSum({ lt: t }),
      instSum({ gte: t, lt: addDays(t, 7) }),
      this.prisma.payment.aggregate({
        where: {
          status: 'success',
          receivedAt: { gte: monthStart },
          feeAccount: { AND: [feeAccountScopeWhere(ctx), branchId ? { branchId } : {}] },
        },
        _sum: { amount: true },
      }),
    ]);
    const remaining = (s: { _sum: { amountDue: Money | null; amountPaid: Money | null } }) =>
      fmt((s._sum.amountDue ?? ZERO).sub(s._sum.amountPaid ?? ZERO));
    return {
      currency: 'INR',
      openAccounts: open._count,
      totalBalance: fmt(open._sum.balanceAmount ?? ZERO),
      overdue: { installments: overdue._count, amount: remaining(overdue) },
      dueThisWeek: { installments: week._count, amount: remaining(week) },
      collectedThisMonth: fmt(collected._sum.amount ?? ZERO),
      asOf: ymd(t),
    };
  }
}
