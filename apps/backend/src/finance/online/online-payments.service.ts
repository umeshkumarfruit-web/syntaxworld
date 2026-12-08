import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { AccessContext } from '../../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../../access/scope';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import { paged, skipTake } from '../../common/pagination';
import { PrismaService } from '../../database/prisma.service';
import { isFeeStaff } from '../../fees/fee-accounts.service';
import { lockAccount } from '../../fees/ledger';
import { localDayRange } from '../../fees/local-time';
import { fmt, type Money, money, minMoney } from '../../fees/money';
import { PaymentsService } from '../../fees/payments.service';
import { EnrollmentsService } from '../../enrollments/enrollments.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { Prisma } from '../../generated/prisma/client';
import { GatewayAccountsService } from '../gateway/gateway-accounts.service';
import {
  RazorpayClient,
  RazorpayError,
  type RzpCreds,
  type RzpPayment,
} from '../gateway/razorpay.client';
import type {
  CreateBatchOrderDto,
  CreateOnlineOrderDto,
  OnlineOrderListQueryDto,
  VerifyOnlinePaymentDto,
} from './online-payments.dto';

type Tx = Prisma.TransactionClient;

/** Order itni der "Pay" ke liye dikhega (iske baad naya order banega). Late capture phir bhi lagega. */
const ORDER_TTL_MS = 30 * 60_000;
/** Isse kam amount online nahi (jab tak poora balance hi isse kam na ho) */
const MIN_ONLINE = money(100);
const MAX_ORDERS_PER_HOUR = 20;

const ORDER_SELECT = {
  id: true,
  instituteId: true,
  branchId: true,
  studentId: true,
  feeAccountId: true,
  purpose: true,
  gatewayAccountId: true,
  env: true,
  providerOrderId: true,
  amount: true,
  amountPaise: true,
  currency: true,
  status: true,
  providerPaymentId: true,
  paymentId: true,
  method: true,
  failureReason: true,
  expiresAt: true,
  lastCheckedAt: true,
  paidAt: true,
  createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  student: { select: { userId: true, fullName: true, studentCode: true, photoFileId: true } },
  payment: { select: { receipt: { select: { receiptNo: true } } } },
  batch: { select: { id: true, code: true, name: true } },
} satisfies Prisma.GatewayOrderSelect;

type OrderRow = Prisma.GatewayOrderGetPayload<{ select: typeof ORDER_SELECT }>;

function orderView(o: OrderRow) {
  return {
    id: o.id,
    providerOrderId: o.providerOrderId,
    feeAccountId: o.feeAccountId,
    purpose: o.purpose,
    batch: o.batch,
    branch: o.branch,
    student: o.student,
    env: o.env,
    amount: fmt(o.amount),
    currency: o.currency,
    status: o.status,
    method: o.method,
    providerPaymentId: o.providerPaymentId,
    paymentId: o.paymentId,
    receiptNo: o.payment?.receipt?.receiptNo ?? null,
    failureReason: o.failureReason,
    expiresAt: o.expiresAt,
    paidAt: o.paidAt,
    lastCheckedAt: o.lastCheckedAt,
    createdAt: o.createdAt,
  };
}

const hmacHex = (data: string | Buffer, secret: string) =>
  createHmac('sha256', secret).update(data).digest('hex');

/** Timing-safe hex compare (length alag ho toh bhi crash nahi) */
function sigEquals(expectedHex: string, givenHex: string): boolean {
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(givenHex, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export type SettleSource = 'verify' | 'webhook' | 'reconcile';

/**
 * Phase 9 M2: student online fee payment (Razorpay, branch ka apna account).
 *
 * Order -> Checkout -> verify / webhook / reconcile. Teeno raaste ek hi `applyCaptured` par aate
 * hain, jo gateway order row lock karke idempotent tarike se EK hi Payment banata hai.
 * Frontend ke "success" par bharosa nahi: signature + Razorpay API se status/amount confirm.
 */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger(OnlinePaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly gateways: GatewayAccountsService,
    private readonly razorpay: RazorpayClient,
    private readonly payments: PaymentsService,
    private readonly notify: NotificationsService,
    private readonly enrollments: EnrollmentsService,
  ) {}

  // ------------------------------------------------------------------ order

  async createOrder(ctx: AccessContext, dto: CreateOnlineOrderDto, rid?: string) {
    // Sirf apna fee account (doosre ka id = 404, pata bhi na chale ki hai)
    const acc = await this.prisma.studentFeeAccount.findFirst({
      where: {
        id: dto.feeAccountId,
        instituteId: ctx.instituteId,
        enrollment: { is: { studentId: ctx.userId } },
      },
      select: {
        id: true,
        branchId: true,
        status: true,
        balanceAmount: true,
        installments: {
          where: { status: { in: ['pending', 'partial', 'overdue'] } },
          orderBy: [{ dueDate: 'asc' }, { seq: 'asc' }],
          select: { amountDue: true, amountPaid: true },
          take: 1,
        },
        enrollment: {
          select: {
            batch: { select: { name: true } },
            student: {
              select: {
                fullName: true,
                studentCode: true,
                user: { select: { email: true, phone: true } },
              },
            },
          },
        },
        institute: { select: { name: true } },
        branch: { select: { name: true } },
      },
    });
    if (!acc) throw ApiError.notFound('Fee account not found');
    if (acc.status !== 'open' || acc.balanceAmount.lte(0)) {
      throw ApiError.unprocessable('NOTHING_DUE', 'There are no pending fees on this account');
    }

    const next = acc.installments[0];
    const amount =
      dto.amount !== undefined
        ? money(dto.amount)
        : next
          ? minMoney(next.amountDue.sub(next.amountPaid), acc.balanceAmount)
          : acc.balanceAmount;
    this.assertAmount(amount, acc.balanceAmount);

    const gw = await this.gateways.activeForBranch(ctx.instituteId, acc.branchId);
    if (!gw) {
      throw ApiError.conflict(
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Online payment is not available for your branch. Please pay at the branch office.',
      );
    }
    const amountPaise = BigInt(amount.mul(100).toFixed(0));
    const now = new Date();

    // Wahi amount ka chalu order ho toh wahi lautao (double tap par do order nahi)
    const open = await this.prisma.gatewayOrder.findFirst({
      where: {
        feeAccountId: acc.id,
        gatewayAccountId: gw.id,
        status: 'created',
        amountPaise,
        expiresAt: { gt: new Date(now.getTime() + 2 * 60_000) },
        // Keys badalne se pehle ka order nayi key ke Checkout mein fail hota hai
        createdAt: { gt: gw.secretsUpdatedAt },
      },
      select: ORDER_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    const checkoutFor = (o: OrderRow) => ({
      order: orderView(o),
      checkout: {
        keyId: gw.keyId,
        orderId: o.providerOrderId,
        amount: Number(o.amountPaise),
        currency: o.currency,
        name: acc.institute.name,
        description: `Fees - ${acc.enrollment.batch.name} (${acc.branch.name})`,
        prefill: {
          name: acc.enrollment.student.fullName,
          email: acc.enrollment.student.user.email ?? '',
          contact: acc.enrollment.student.user.phone ?? '',
        },
        notes: { studentCode: acc.enrollment.student.studentCode },
      },
    });
    if (open) return { ...checkoutFor(open), reused: true };

    await this.assertOrderRate(ctx.userId, now);

    const creds = await this.gateways.credentials(gw.id);
    let rzpOrder;
    try {
      rzpOrder = await this.razorpay.createOrder(creds, {
        amountPaise: Number(amountPaise),
        receipt: `fa_${acc.id.slice(-12)}_${now.getTime().toString(36)}`,
        notes: {
          institute_id: ctx.instituteId,
          branch_id: acc.branchId,
          fee_account_id: acc.id,
          student_code: acc.enrollment.student.studentCode,
        },
      });
    } catch (e) {
      throw this.gatewayDown(e);
    }
    if (rzpOrder.amount !== Number(amountPaise) || rzpOrder.currency !== 'INR') {
      this.logger.error(`Razorpay order ${rzpOrder.id} amount/currency mismatch`);
      throw this.gatewayDown(new RazorpayError(200, 'order_mismatch'));
    }

    const o = await this.prisma.$transaction(async (tx) => {
      const row = await tx.gatewayOrder.create({
        data: {
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          studentId: ctx.userId,
          feeAccountId: acc.id,
          gatewayAccountId: gw.id,
          env: gw.env,
          providerOrderId: rzpOrder.id,
          amount,
          amountPaise,
          expiresAt: new Date(now.getTime() + ORDER_TTL_MS),
        },
        select: ORDER_SELECT,
      });
      await this.audit.log(
        {
          action: 'online_payment.order_created',
          entityType: 'gateway_order',
          entityId: row.id,
          instituteId: ctx.instituteId,
          branchId: acc.branchId,
          actorUserId: ctx.userId,
          after: {
            amount: fmt(amount),
            providerOrderId: rzpOrder.id,
            gatewayAccountId: gw.id,
            env: gw.env,
          },
          requestId: rid,
        },
        tx,
      );
      return row;
    });
    return { ...checkoutFor(o), reused: false };
  }

  /**
   * Student app se batch kharidna (poori fees). Batch par admin ne "Online admission" ON kiya ho.
   * Enrollment + fee account capture hone par hi banta hai (applyCaptured) -> turant access.
   */
  async createBatchOrder(ctx: AccessContext, dto: CreateBatchOrderDto, rid?: string) {
    const student = await this.prisma.studentProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        fullName: true,
        studentCode: true,
        user: { select: { email: true, phone: true } },
      },
    });
    if (!student) throw ApiError.notFound('Batch not found');
    const batch = await this.prisma.batch.findFirst({
      where: { id: dto.batchId, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        id: true,
        name: true,
        branchId: true,
        status: true,
        capacity: true,
        onlineAdmission: true,
        onlineFeePlanId: true,
        courses: { select: { courseId: true } },
        branch: { select: { name: true } },
        institute: { select: { name: true } },
        _count: { select: { enrollments: { where: { status: 'active' } } } },
      },
    });
    if (!batch) throw ApiError.notFound('Batch not found');
    // Har open batch app se kharida ja sakta hai (gateway active ho). Student koi bhi active plan
    // chun sakta hai jo is batch ke course ka ho (full ya EMI); default: batch ka online plan,
    // warna course ka sabse sasta active plan.
    const plan = await this.prisma.feePlan.findFirst({
      where: {
        ...(dto.feePlanId || batch.onlineFeePlanId
          ? { id: dto.feePlanId ?? batch.onlineFeePlanId! }
          : { isActive: true }),
        instituteId: ctx.instituteId,
        courseId: { in: batch.courses.map((c) => c.courseId) },
      },
      orderBy: { totalAmount: 'asc' },
      select: {
        id: true,
        isActive: true,
        totalAmount: true,
        installments: { orderBy: { seq: 'asc' }, take: 1, select: { amount: true } },
      },
    });
    if (!plan) throw ApiError.notFound('Fee plan not found for this batch');
    if (!plan.isActive || (batch.status !== 'upcoming' && batch.status !== 'running')) {
      throw ApiError.unprocessable(
        'ADMISSION_CLOSED',
        'Online admission for this batch is closed. Please contact the branch office.',
      );
    }
    const enrolled = await this.prisma.studentEnrollment.findUnique({
      where: { batchId_studentId: { batchId: batch.id, studentId: ctx.userId } },
      select: { status: true },
    });
    if (enrolled?.status === 'active') {
      throw ApiError.conflict('ALREADY_ENROLLED', 'You are already in this batch');
    }
    if (batch.capacity !== null && batch._count.enrollments >= batch.capacity) {
      throw ApiError.conflict('BATCH_FULL', 'This batch is full');
    }
    const gw = await this.gateways.activeForBranch(ctx.instituteId, batch.branchId);
    if (!gw) {
      throw ApiError.conflict(
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Online payment is not available for this branch. Please contact the branch office.',
      );
    }
    // EMI: pehli installment abhi; admission isi par ho jata hai, baaki Fees screen se
    const first = plan.installments[0]?.amount;
    const payFirst = dto.payment === 'first_installment' && !!first && first.lt(plan.totalAmount);
    const amount = payFirst ? first : plan.totalAmount;
    if (amount.lte(0)) {
      throw ApiError.unprocessable('AMOUNT_TOO_SMALL', 'This fee plan has nothing to pay now');
    }
    const amountPaise = BigInt(amount.mul(100).toFixed(0));
    const now = new Date();
    const checkoutFor = (o: OrderRow) => ({
      order: orderView(o),
      checkout: {
        keyId: gw.keyId,
        orderId: o.providerOrderId,
        amount: Number(o.amountPaise),
        currency: o.currency,
        name: batch.institute.name,
        description: `Admission${payFirst ? ' (EMI 1)' : ''} - ${batch.name} (${batch.branch.name})`,
        prefill: {
          name: student.fullName,
          email: student.user.email ?? '',
          contact: student.user.phone ?? '',
        },
        notes: { studentCode: student.studentCode },
      },
    });

    // Double tap: wahi chalu order lautao
    const open = await this.prisma.gatewayOrder.findFirst({
      where: {
        purpose: 'batch_purchase',
        batchId: batch.id,
        studentId: ctx.userId,
        gatewayAccountId: gw.id,
        feePlanId: plan.id,
        status: 'created',
        amountPaise,
        expiresAt: { gt: new Date(now.getTime() + 2 * 60_000) },
        // Keys badalne se pehle ka order nayi key ke Checkout mein fail hota hai
        createdAt: { gt: gw.secretsUpdatedAt },
      },
      select: ORDER_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    if (open) return { ...checkoutFor(open), reused: true };
    await this.assertOrderRate(ctx.userId, now);

    const creds = await this.gateways.credentials(gw.id);
    let rzpOrder;
    try {
      rzpOrder = await this.razorpay.createOrder(creds, {
        amountPaise: Number(amountPaise),
        receipt: `ad_${batch.id.slice(-12)}_${now.getTime().toString(36)}`,
        notes: {
          institute_id: ctx.instituteId,
          branch_id: batch.branchId,
          batch_id: batch.id,
          student_code: student.studentCode,
        },
      });
    } catch (e) {
      throw this.gatewayDown(e);
    }
    if (rzpOrder.amount !== Number(amountPaise) || rzpOrder.currency !== 'INR') {
      throw this.gatewayDown(new RazorpayError(200, 'order_mismatch'));
    }
    const o = await this.prisma.$transaction(async (tx) => {
      const row = await tx.gatewayOrder.create({
        data: {
          instituteId: ctx.instituteId,
          branchId: batch.branchId,
          studentId: ctx.userId,
          purpose: 'batch_purchase',
          batchId: batch.id,
          feePlanId: plan.id,
          gatewayAccountId: gw.id,
          env: gw.env,
          providerOrderId: rzpOrder.id,
          amount,
          amountPaise,
          expiresAt: new Date(now.getTime() + ORDER_TTL_MS),
        },
        select: ORDER_SELECT,
      });
      await this.audit.log(
        {
          action: 'online_payment.order_created',
          entityType: 'gateway_order',
          entityId: row.id,
          instituteId: ctx.instituteId,
          branchId: batch.branchId,
          actorUserId: ctx.userId,
          after: {
            purpose: 'batch_purchase',
            batchId: batch.id,
            feePlanId: plan.id,
            payment: payFirst ? 'first_installment' : 'full',
            amount: fmt(amount),
            providerOrderId: rzpOrder.id,
          },
          requestId: rid,
        },
        tx,
      );
      return row;
    });
    return { ...checkoutFor(o), reused: false };
  }

  private async assertOrderRate(studentId: string, now: Date) {
    const recent = await this.prisma.gatewayOrder.count({
      where: { studentId, createdAt: { gt: new Date(now.getTime() - 3600_000) } },
    });
    if (recent >= MAX_ORDERS_PER_HOUR) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_PAYMENT_ATTEMPTS',
        'Too many payment attempts. Please try again after some time.',
      );
    }
  }

  private assertAmount(amount: Money, balance: Money) {
    if (amount.gt(balance)) {
      throw ApiError.unprocessable(
        'AMOUNT_EXCEEDS_BALANCE',
        `Amount ${fmt(amount)} is more than the pending fees ${fmt(balance)}`,
      );
    }
    if (amount.lt(MIN_ONLINE) && !amount.eq(balance)) {
      throw ApiError.unprocessable(
        'AMOUNT_TOO_SMALL',
        `The minimum online payment is Rs. ${fmt(MIN_ONLINE)} (or the full pending amount)`,
      );
    }
    if (amount.lte(0)) {
      throw ApiError.unprocessable('AMOUNT_TOO_SMALL', 'Amount must be more than zero');
    }
  }

  // ----------------------------------------------------------------- verify

  /** Checkout success ke baad app yeh bhejta hai. Signature + Razorpay se confirm. */
  async verify(ctx: AccessContext, dto: VerifyOnlinePaymentDto, rid?: string) {
    const o = await this.prisma.gatewayOrder.findFirst({
      where: {
        providerOrderId: dto.razorpayOrderId,
        instituteId: ctx.instituteId,
        studentId: ctx.userId,
      },
      select: ORDER_SELECT,
    });
    if (!o) throw ApiError.notFound('Payment order not found');

    const creds = await this.gateways.credentials(o.gatewayAccountId);
    const expected = hmacHex(`${o.providerOrderId}|${dto.razorpayPaymentId}`, creds.keySecret);
    if (!sigEquals(expected, dto.razorpaySignature)) {
      await this.audit.log({
        action: 'online_payment.signature_invalid',
        entityType: 'gateway_order',
        entityId: o.id,
        instituteId: o.instituteId,
        branchId: o.branchId,
        actorUserId: ctx.userId,
        after: { providerPaymentId: dto.razorpayPaymentId },
        requestId: rid,
      });
      throw ApiError.unprocessable(
        'INVALID_PAYMENT_SIGNATURE',
        'The payment could not be verified. If money was deducted, it will be updated automatically.',
      );
    }
    if (o.status === 'paid') return this.get(ctx, o.id);

    let rp: RzpPayment;
    try {
      rp = await this.razorpay.fetchPayment(creds, dto.razorpayPaymentId);
    } catch (e) {
      throw this.gatewayDown(e);
    }
    if (rp.order_id !== o.providerOrderId) {
      throw ApiError.unprocessable(
        'PAYMENT_ORDER_MISMATCH',
        'This payment does not belong to this order',
      );
    }
    await this.settle(o.id, creds, rp, 'verify');
    return this.get(ctx, o.id);
  }

  // ------------------------------------------------------------- reconcile

  /** Razorpay se order ke saare payments laakar status theek karna (staff ya apna order) */
  async refresh(ctx: AccessContext, id: string) {
    const o = await this.findScoped(ctx, id);
    await this.reconcile(o.id);
    return this.get(ctx, id);
  }

  async reconcile(orderId: string): Promise<void> {
    const o = await this.prisma.gatewayOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        providerOrderId: true,
        gatewayAccountId: true,
        expiresAt: true,
      },
    });
    if (o.status === 'paid' || o.status === 'needs_review') return;
    const creds = await this.gateways.credentials(o.gatewayAccountId);
    let items: RzpPayment[];
    try {
      items = await this.razorpay.fetchOrderPayments(creds, o.providerOrderId);
    } catch (e) {
      await this.prisma.gatewayOrder.update({
        where: { id: o.id },
        data: { lastCheckedAt: new Date() },
      });
      throw this.gatewayDown(e);
    }
    const best =
      items.find((p) => p.status === 'captured') ??
      items.find((p) => p.status === 'authorized') ??
      items.find((p) => p.status === 'failed');
    if (best) await this.settle(o.id, creds, best, 'reconcile');

    const now = new Date();
    await this.prisma.gatewayOrder.updateMany({
      where: { id: o.id, status: 'created', expiresAt: { lt: now } },
      data: { status: 'expired' },
    });
    await this.prisma.gatewayOrder.update({ where: { id: o.id }, data: { lastCheckedAt: now } });
  }

  // ---------------------------------------------------------------- webhook

  /**
   * Razorpay webhook (branch account ke URL par). Raw body HMAC; event-id par dedupe.
   * Processing fail ho toh 5xx -> Razorpay retry karega (event row processed nahi hoti).
   */
  async webhook(
    gatewayAccountId: string,
    raw: Buffer | undefined,
    body: unknown,
    signature: string | undefined,
    eventIdHeader: string | undefined,
  ) {
    const secrets = await this.gateways.webhookSecrets(gatewayAccountId);
    if (secrets === null) throw ApiError.notFound('Unknown webhook endpoint');
    if (!raw || !signature || secrets.length === 0) {
      throw ApiError.unprocessable('INVALID_SIGNATURE', 'Webhook signature is missing or invalid');
    }
    const sig = signature.trim().toLowerCase();
    if (!secrets.some((s) => sigEquals(hmacHex(raw, s), sig))) {
      this.logger.warn(`Webhook with invalid signature for gateway account ${gatewayAccountId}`);
      throw ApiError.unprocessable('INVALID_SIGNATURE', 'Webhook signature is missing or invalid');
    }

    const ev = (body ?? {}) as {
      event?: string;
      payload?: { payment?: { entity?: RzpPayment } };
    };
    const eventType = String(ev.event ?? 'unknown').slice(0, 60);
    const eventId = (
      eventIdHeader?.trim() || `sha256:${createHash('sha256').update(raw).digest('hex')}`
    ).slice(0, 120);

    let event = await this.prisma.gatewayEvent.findUnique({
      where: { provider_eventId: { provider: 'razorpay', eventId } },
      select: { id: true, processedAt: true, gatewayAccountId: true },
    });
    if (!event) {
      try {
        event = await this.prisma.gatewayEvent.create({
          data: {
            provider: 'razorpay',
            eventId,
            eventType,
            signatureValid: true,
            payload: body as Prisma.InputJsonValue,
            gatewayAccountId,
          },
          select: { id: true, processedAt: true, gatewayAccountId: true },
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        event = await this.prisma.gatewayEvent.findUniqueOrThrow({
          where: { provider_eventId: { provider: 'razorpay', eventId } },
          select: { id: true, processedAt: true, gatewayAccountId: true },
        });
      }
    }
    if (event.gatewayAccountId !== gatewayAccountId) {
      // Same event id doosre account ke URL par: ignore (replay attempt)
      return { received: true, duplicate: true };
    }
    if (event.processedAt) return { received: true, duplicate: true };

    let paymentId: string | null = null;
    const rp = ev.payload?.payment?.entity;
    if (
      rp?.order_id &&
      ['payment.captured', 'order.paid', 'payment.authorized', 'payment.failed'].includes(eventType)
    ) {
      const o = await this.prisma.gatewayOrder.findFirst({
        where: { providerOrderId: rp.order_id, gatewayAccountId },
        select: { id: true },
      });
      if (o) {
        const creds = await this.gateways.credentials(gatewayAccountId);
        paymentId = await this.settle(o.id, creds, rp, 'webhook');
      }
    }
    await this.prisma.gatewayEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date(), ...(paymentId ? { paymentId } : {}) },
    });
    return { received: true, duplicate: false };
  }

  // ----------------------------------------------------------------- settle

  /** Ek Razorpay payment ka nateeja order par lagana. Return: Payment id (agar bana / tha). */
  private async settle(
    orderId: string,
    creds: RzpCreds,
    rp: RzpPayment,
    source: SettleSource,
  ): Promise<string | null> {
    let p = rp;
    if (p.status === 'authorized') {
      const o = await this.prisma.gatewayOrder.findUniqueOrThrow({
        where: { id: orderId },
        select: { amountPaise: true, paymentId: true },
      });
      if (o.paymentId) return o.paymentId;
      try {
        p = await this.razorpay.capturePayment(creds, rp.id, Number(o.amountPaise));
      } catch (e) {
        // Capture baad mein (reconcile / webhook). Abhi kuch nahi badla.
        this.logger.warn(`Capture failed for ${rp.id}: ${(e as Error).message}`);
        return null;
      }
    }
    if (p.status === 'captured') return this.applyCaptured(orderId, p, source);
    if (p.status === 'failed') await this.markFailed(orderId, p);
    return null;
  }

  private async markFailed(orderId: string, rp: RzpPayment) {
    await this.prisma.gatewayOrder.updateMany({
      where: { id: orderId, status: 'created' },
      data: {
        status: 'failed',
        method: rp.method?.slice(0, 30) ?? null,
        failureReason: (rp.error_description ?? 'Payment failed').slice(0, 300),
      },
    });
  }

  /**
   * Captured payment -> Payment + allocation + receipt. Gateway order row lock ke andar, isliye
   * verify / webhook / reconcile ek saath aayein toh bhi EK hi Payment banega.
   */
  /**
   * Captured payment -> (batch kharid ho toh enrollment + fee account) + Payment + allocation +
   * receipt. Gateway order row lock ke andar, isliye verify / webhook / reconcile ek saath aayein
   * toh bhi EK hi Payment banega.
   */
  async applyCaptured(
    orderId: string,
    rp: RzpPayment,
    source: SettleSource,
  ): Promise<string | null> {
    try {
      return await this.prisma.$transaction((tx) =>
        this.applyCapturedInTx(tx, orderId, rp, source),
      );
    } catch (e) {
      // Batch kharid: admission ka niyam toota (jaise seat beech mein bhar gayi). Poora transaction
      // rollback hua; paisa aa chuka hai -> order needs_review (staff refund / adjust karega).
      if (e instanceof ApiError && e.getStatus() < 500 && e.code !== 'PAYMENT_ORDER_MISMATCH') {
        return this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM gateway_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
          const o = await tx.gatewayOrder.findUniqueOrThrow({
            where: { id: orderId },
            select: {
              id: true,
              instituteId: true,
              branchId: true,
              amount: true,
              paymentId: true,
              status: true,
            },
          });
          if (o.paymentId) return o.paymentId;
          if (o.status !== 'needs_review') {
            await this.toReview(
              tx,
              o,
              rp.id,
              rp.method?.slice(0, 30) ?? null,
              `Paid online, but admission could not be completed: ${e.message}`,
              source,
            );
          }
          return null;
        });
      }
      throw e;
    }
  }

  private async applyCapturedInTx(
    tx: Tx,
    orderId: string,
    rp: RzpPayment,
    source: SettleSource,
  ): Promise<string | null> {
    await tx.$queryRaw`SELECT id FROM gateway_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
    const o = await tx.gatewayOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        id: true,
        instituteId: true,
        branchId: true,
        studentId: true,
        feeAccountId: true,
        purpose: true,
        batchId: true,
        feePlanId: true,
        gatewayAccountId: true,
        providerOrderId: true,
        providerPaymentId: true,
        amount: true,
        amountPaise: true,
        status: true,
        paymentId: true,
      },
    });
    if (o.paymentId) return o.paymentId;
    if (o.status === 'needs_review') return null;
    if (rp.order_id !== o.providerOrderId) {
      throw ApiError.unprocessable('PAYMENT_ORDER_MISMATCH', 'Payment does not belong to order');
    }
    const method = rp.method?.slice(0, 30) ?? null;

    if (rp.amount !== Number(o.amountPaise) || rp.currency !== 'INR') {
      await this.toReview(tx, o, rp.id, method, 'Captured amount does not match the order', source);
      return null;
    }

    let feeAccountId = o.feeAccountId;
    let enrollmentId: string | null = null;
    if (o.purpose === 'batch_purchase') {
      const r = await this.admitInTx(tx, o);
      feeAccountId = r.feeAccountId;
      enrollmentId = r.enrollmentId;
    }
    if (!feeAccountId) throw new Error('Gateway order without a fee account');

    const acc = await lockAccount(tx, feeAccountId);
    if (acc.status !== 'open' || o.amount.gt(acc.balanceAmount)) {
      if (enrollmentId) {
        // Naya account aur amount = plan total; ye tabhi hoga jab plan beech mein badla. Rollback.
        throw ApiError.unprocessable('ADMISSION_AMOUNT_MISMATCH', 'The fee plan total changed');
      }
      await this.toReview(
        tx,
        o,
        rp.id,
        method,
        'Paid online, but the pending fees had already changed. Refund or adjust this amount.',
        source,
      );
      return null;
    }
    const { paymentId, receiptNo } = await this.payments.recordOnlineInTx(tx, acc, {
      amount: o.amount,
      gatewayAccountId: o.gatewayAccountId,
      providerOrderId: o.providerOrderId,
      providerPaymentId: rp.id,
      gatewayOrderId: o.id,
    });
    await tx.gatewayOrder.update({
      where: { id: o.id },
      data: {
        status: 'paid',
        paymentId,
        providerPaymentId: rp.id,
        feeAccountId,
        method,
        failureReason: null,
        paidAt: new Date(),
      },
    });
    await this.audit.log(
      {
        action: 'online_payment.paid',
        entityType: 'gateway_order',
        entityId: o.id,
        instituteId: o.instituteId,
        branchId: o.branchId,
        after: {
          paymentId,
          receiptNo,
          providerPaymentId: rp.id,
          source,
          ...(enrollmentId ? { enrollmentId, purpose: 'batch_purchase' } : {}),
        },
      },
      tx,
    );
    return paymentId;
  }

  /**
   * Batch kharid ka admission (capture ke transaction mein). Niyam toote toh ApiError ->
   * poora rollback, phir applyCaptured order ko needs_review karta hai.
   */
  private async admitInTx(
    tx: Tx,
    o: {
      id: string;
      instituteId: string;
      studentId: string;
      batchId: string | null;
      feePlanId: string | null;
    },
  ): Promise<{ enrollmentId: string; feeAccountId: string }> {
    if (!o.batchId || !o.feePlanId) throw new Error('Batch purchase order without batch/plan');
    await tx.$queryRaw`SELECT id FROM batches WHERE id = ${o.batchId}::uuid FOR UPDATE`;
    const batch = await tx.batch.findFirst({
      where: { id: o.batchId, deletedAt: null },
      select: { id: true, branchId: true, status: true, capacity: true },
    });
    if (!batch || (batch.status !== 'upcoming' && batch.status !== 'running')) {
      throw ApiError.unprocessable('BATCH_CLOSED', 'The batch is closed');
    }
    const existing = await tx.studentEnrollment.findUnique({
      where: { batchId_studentId: { batchId: batch.id, studentId: o.studentId } },
      select: { status: true, feeAccount: { select: { id: true } } },
    });
    if (existing?.status === 'active') {
      throw ApiError.conflict('ALREADY_ENROLLED', 'The student is already in this batch');
    }
    if (existing?.feeAccount) {
      throw ApiError.conflict('FEE_ACCOUNT_EXISTS', 'An old fee account exists for this batch');
    }
    // Student ki taraf se (audit actor = student). createInTx sirf instituteId / userId use karta hai.
    const sctx: AccessContext = {
      userId: o.studentId,
      instituteId: o.instituteId,
      sessionId: `gateway-order:${o.id}`,
      roles: [{ key: 'student', branchId: batch.branchId }],
      permissions: new Set(),
      branchScope: [batch.branchId],
    };
    const enrollmentId = await this.enrollments.createInTx(
      tx,
      sctx,
      batch,
      o.studentId,
      { batchId: batch.id, feePlanId: o.feePlanId },
      undefined,
      undefined,
      'online',
    );
    const acc = await tx.studentFeeAccount.findUniqueOrThrow({
      where: { enrollmentId },
      select: { id: true },
    });
    // Is course ki pending admission request: payment hi approval hai (admin ko kuch nahi karna)
    const plan = await tx.feePlan.findUniqueOrThrow({
      where: { id: o.feePlanId },
      select: { courseId: true },
    });
    await tx.admissionRequest.updateMany({
      where: {
        instituteId: o.instituteId,
        studentId: o.studentId,
        courseId: plan.courseId,
        status: 'pending',
      },
      data: {
        status: 'approved',
        decidedAt: new Date(),
        decisionNote: 'Paid online - admission confirmed automatically',
        batchId: batch.id,
        enrollmentId,
      },
    });
    return { enrollmentId, feeAccountId: acc.id };
  }

  private async toReview(
    tx: Tx,
    o: { id: string; instituteId: string; branchId: string; amount: Money },
    providerPaymentId: string,
    method: string | null,
    reason: string,
    source: SettleSource,
  ) {
    await tx.gatewayOrder.update({
      where: { id: o.id },
      data: { status: 'needs_review', providerPaymentId, method, failureReason: reason },
    });
    await this.audit.log(
      {
        action: 'online_payment.needs_review',
        entityType: 'gateway_order',
        entityId: o.id,
        instituteId: o.instituteId,
        branchId: o.branchId,
        after: { providerPaymentId, reason, source, amount: fmt(o.amount) },
      },
      tx,
    );
    await this.notify.send(tx, {
      template: 'payment.needs_review',
      vars: { amount: fmt(o.amount), reason },
      instituteId: o.instituteId,
      branchId: o.branchId,
      to: { roles: ['super_admin', 'branch_admin'] },
      data: { gatewayOrderId: o.id },
    });
  }

  // ------------------------------------------------------------------ reads

  private scopeWhere(ctx: AccessContext): Prisma.GatewayOrderWhereInput {
    if (isFeeStaff(ctx)) return { instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) };
    return { instituteId: ctx.instituteId, studentId: ctx.userId };
  }

  private async findScoped(ctx: AccessContext, id: string): Promise<OrderRow> {
    const o = await this.prisma.gatewayOrder.findFirst({
      where: { AND: [this.scopeWhere(ctx), { id }] },
      select: ORDER_SELECT,
    });
    if (!o) throw ApiError.notFound('Online payment not found');
    return o;
  }

  async get(ctx: AccessContext, id: string) {
    return orderView(await this.findScoped(ctx, id));
  }

  async list(ctx: AccessContext, q: OnlineOrderListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({
        where: { id: q.branchId, instituteId: ctx.instituteId, deletedAt: null },
      });
      assertBranchInScope(ctx, b);
    }
    const tz = await this.payments.timezone(ctx.instituteId);
    const createdAt: Prisma.DateTimeFilter = {};
    if (q.from) createdAt.gte = localDayRange(tz, q.from).start;
    if (q.to) createdAt.lt = localDayRange(tz, q.to).end;
    const where: Prisma.GatewayOrderWhereInput = {
      AND: [
        this.scopeWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.status ? { status: q.status } : {},
        q.feeAccountId ? { feeAccountId: q.feeAccountId } : {},
        q.from || q.to ? { createdAt } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.gatewayOrder.findMany({
        where,
        select: ORDER_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.gatewayOrder.count({ where }),
    ]);
    return paged(rows.map(orderView), total, q);
  }

  // ---------------------------------------------------------------- helpers

  private gatewayDown(e: unknown): ApiError {
    if (e instanceof ApiError) return e;
    if (e instanceof RazorpayError && e.status === 401) {
      this.logger.error('Razorpay rejected stored credentials; branch admin must re-verify');
    }
    return new ApiError(
      HttpStatus.BAD_GATEWAY,
      'GATEWAY_UNREACHABLE',
      'Online payment is temporarily unavailable. Please try again in a few minutes.',
    );
  }
}
