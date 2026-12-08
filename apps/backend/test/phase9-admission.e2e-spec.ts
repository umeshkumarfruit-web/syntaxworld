import { createHmac } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import {
  RazorpayClient,
  RazorpayError,
  type RzpCreds,
  type RzpPayment,
} from '../src/finance/gateway/razorpay.client';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rid = () => Math.random().toString(36).slice(2, 12).padEnd(10, 'x');
const num = () => Math.floor(Math.random() * 1e8);
const DAY = 86_400_000;
const ymdPlus = (d: number) =>
  new Date(Date.parse(new Date().toISOString().slice(0, 10)) + d * DAY).toISOString().slice(0, 10);
const hmac = (data: string, secret: string) =>
  createHmac('sha256', secret).update(data).digest('hex');

type FakePay = RzpPayment & { keyId: string };

/** In-memory Razorpay (koi network call nahi) */
class FakeRazorpay {
  orders = new Map<string, { amount: number; keyId: string }>();
  payments = new Map<string, FakePay>();
  async checkCredentials() {
    return { ok: true as const };
  }
  async createOrder(c: RzpCreds, o: { amountPaise: number }) {
    const id = `order_${rid()}`;
    this.orders.set(id, { amount: o.amountPaise, keyId: c.keyId });
    return { id, amount: o.amountPaise, currency: 'INR', status: 'created' as const };
  }
  pay(orderId: string): string {
    const o = this.orders.get(orderId)!;
    const id = `pay_${rid()}`;
    this.payments.set(id, {
      id,
      order_id: orderId,
      amount: o.amount,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      keyId: o.keyId,
    });
    return id;
  }
  async fetchPayment(c: RzpCreds, id: string) {
    const p = this.payments.get(id);
    if (!p || p.keyId !== c.keyId) throw new RazorpayError(400, 'BAD_REQUEST_ERROR');
    return { ...p };
  }
  async fetchOrderPayments(c: RzpCreds, orderId: string) {
    return [...this.payments.values()].filter((p) => p.order_id === orderId && p.keyId === c.keyId);
  }
  async capturePayment(_c: RzpCreds, id: string) {
    const p = this.payments.get(id)!;
    p.status = 'captured';
    return { ...p };
  }
}

const SECRET = 'goodSecretAdmission123';
const HOOK = 'whsec-admission-1';

describe('Phase 9: online admission - buy a batch from the app (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const rzp = new FakeRazorpay();
  let A: World;
  let sa: Tokens, ba: Tokens, tr: Tokens;
  let courseId: string, fullPlan: string, emiPlan: string, otherPlan: string;
  let batchId: string;
  let gw: string;
  const keyId = `rzp_test_${rid()}`;

  const newStudent = async () => {
    const email = `adm-${num()}@a.test`;
    const s = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(ba))
        .send({ branchId: A.branchA, fullName: 'Buyer Student', email })
        .expect(201)
    ).body.data as { student: { id: string }; temporaryPassword: string };
    return {
      id: s.student.id,
      tok: await login(app, A, { email, password: s.temporaryPassword } as never),
    };
  };
  const buy = (t: Tokens, id = batchId) =>
    http(app)
      .post('/api/v1/finance/online-payments/batch-orders')
      .set(auth(t))
      .send({ batchId: id });
  const verify = (t: Tokens, orderId: string, payId: string) =>
    http(app)
      .post('/api/v1/finance/online-payments/verify')
      .set(auth(t))
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: hmac(`${orderId}|${payId}`, SECRET),
      });
  const hook = (payId: string) => {
    const { keyId: _k, ...entity } = rzp.payments.get(payId)!;
    const raw = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity } } });
    return http(app)
      .post(`/api/v1/finance/webhooks/razorpay/${gw}`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', hmac(raw, HOOK))
      .set('X-Razorpay-Event-Id', `evt_${rid()}`)
      .send(raw);
  };
  const patchBatch = (t: Tokens, body: Record<string, unknown>) =>
    http(app).patch(`/api/v1/batches/${batchId}`).set(auth(t)).send(body);
  const listing = async (t: Tokens) =>
    (await http(app).get(`/api/v1/me/courses/${courseId}/batches`).set(auth(t)).expect(200)).body
      .data;

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: RazorpayClient, useValue: rzp }]);
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p9adm');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    ba = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    tr = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));

    courseId = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `AD${num()}`, title: 'Web', baseFee: 20000, status: 'published' })
        .expect(201)
    ).body.data.id;
    const plan = async (
      name: string,
      inst: { seq: number; dueAfterDays: number; amount: number }[],
      cId = courseId,
    ) =>
      (
        await http(app)
          .post('/api/v1/fee-plans')
          .set(auth(sa))
          .send({
            courseId: cId,
            name,
            totalAmount: inst.reduce((s, i) => s + i.amount, 0),
            installments: inst,
          })
          .expect(201)
      ).body.data.id as string;
    fullPlan = await plan('Full', [{ seq: 1, dueAfterDays: 0, amount: 20000 }]);
    emiPlan = await plan('2 EMI', [
      { seq: 1, dueAfterDays: 0, amount: 11000 },
      { seq: 2, dueAfterDays: 30, amount: 11000 },
    ]);
    const other = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `OT${num()}`, title: 'Other', baseFee: 1000, status: 'published' })
        .expect(201)
    ).body.data.id;
    otherPlan = await plan('Other full', [{ seq: 1, dueAfterDays: 0, amount: 1000 }], other);

    batchId = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(ba))
        .send({
          branchId: A.branchA,
          code: 'ADM1',
          name: 'Admission Batch',
          startDate: ymdPlus(3),
          capacity: 2,
          courseIds: [courseId],
        })
        .expect(201)
    ).body.data.id;

    gw = (
      await http(app)
        .post('/api/v1/finance/gateway-accounts')
        .set(auth(ba))
        .send({ branchId: A.branchA, env: 'test', keyId, keySecret: SECRET, webhookSecret: HOOK })
        .expect(201)
    ).body.data.id;
    await http(app).post(`/api/v1/finance/gateway-accounts/${gw}/verify`).set(auth(ba)).expect(200);
  });

  afterAll(async () => {
    await app.close();
  });

  it('admin: plan required, plan must belong to a course of the batch, trainer denied', async () => {
    const r = await patchBatch(ba, { onlineAdmission: true }).expect(422);
    expect(r.body.error.code).toBe('ONLINE_FEE_PLAN_REQUIRED');
    const m = await patchBatch(ba, { onlineAdmission: true, onlineFeePlanId: otherPlan }).expect(
      422,
    );
    expect(m.body.error.code).toBe('FEE_PLAN_COURSE_MISMATCH');
    await patchBatch(tr, { onlineAdmission: true, onlineFeePlanId: fullPlan }).expect(403);
  });

  let stu1: { id: string; tok: Tokens };

  it('not offered until admin turns it on; then shows price; gateway needed for Buy', async () => {
    stu1 = await newStudent();
    let d = await listing(stu1.tok);
    // Toggle ke bina bhi: course ka sabse sasta active plan; gateway abhi nahi
    expect(d.batches[0].onlineAdmission).toMatchObject({ price: '20000.00', available: false });

    const on = await patchBatch(ba, { onlineAdmission: true, onlineFeePlanId: fullPlan }).expect(
      200,
    );
    expect(on.body.data).toMatchObject({
      onlineAdmission: true,
      onlineFeePlan: { id: fullPlan, totalAmount: '20000.00' },
    });

    d = await listing(stu1.tok);
    expect(d.batches[0].onlineAdmission).toEqual({
      price: '20000.00',
      feePlanName: 'Full',
      available: false,
    });
    const ng = await buy(stu1.tok).expect(409);
    expect(ng.body.error.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');

    await http(app)
      .post(`/api/v1/finance/gateway-accounts/${gw}/activate`)
      .set(auth(ba))
      .expect(200);
    d = await listing(stu1.tok);
    expect(d.batches[0].onlineAdmission.available).toBe(true);
  });

  it('pay full fee -> instant enrollment, fee account settled, receipt; no access before capture', async () => {
    const r = await buy(stu1.tok).expect(201);
    const orderId = r.body.data.checkout.orderId as string;
    expect(r.body.data.checkout).toMatchObject({ keyId, amount: 2000000 });
    expect(r.body.data.order).toMatchObject({ purpose: 'batch_purchase', feeAccountId: null });
    // payment se pehle: koi enrollment nahi
    expect(await prisma.studentEnrollment.count({ where: { batchId, studentId: stu1.id } })).toBe(
      0,
    );

    const payId = rzp.pay(orderId);
    const v = await verify(stu1.tok, orderId, payId).expect(200);
    expect(v.body.data).toMatchObject({ status: 'paid', purpose: 'batch_purchase' });
    expect(v.body.data.receiptNo).toMatch(/^RCP-BRA-/);

    const e = await prisma.studentEnrollment.findFirstOrThrow({
      where: { batchId, studentId: stu1.id },
      include: { feeAccount: true },
    });
    expect(e).toMatchObject({ status: 'active', source: 'online' });
    expect(e.feeAccount).toMatchObject({ status: 'settled' });
    expect(e.feeAccount!.balanceAmount.toFixed(2)).toBe('0.00');

    // app: batch ab "enrolled", fees screen mein account settled
    const d = await listing(stu1.tok);
    expect(d.batches[0]).toMatchObject({ enrolled: true });
    expect(d.batches[0].onlineAdmission.available).toBe(false);
    const fees = await http(app).get('/api/v1/me/fees').set(auth(stu1.tok)).expect(200);
    expect(fees.body.data.accounts[0]).toMatchObject({ status: 'settled', balanceAmount: '0.00' });

    // duplicate webhook: koi doosra enrollment/payment nahi
    await hook(payId).expect(200);
    expect(await prisma.payment.count({ where: { gatewayOrderId: orderId } })).toBe(1);
    await buy(stu1.tok).expect(409);
  });

  it('seat taken while paying -> money goes to needs_review, no over-capacity enrollment', async () => {
    const s2 = await newStudent();
    const s3 = await newStudent();
    const o2 = (await buy(s2.tok).expect(201)).body.data.checkout.orderId as string;
    const o3 = (await buy(s3.tok).expect(201)).body.data.checkout.orderId as string; // 1 seat bachi thi
    const p2 = rzp.pay(o2);
    const p3 = rzp.pay(o3);
    expect((await verify(s2.tok, o2, p2).expect(200)).body.data.status).toBe('paid');
    const late = await hook(p3).expect(200);
    expect(late.body.received).toBe(true);
    const o = await prisma.gatewayOrder.findUniqueOrThrow({ where: { providerOrderId: o3 } });
    expect(o.status).toBe('needs_review');
    expect(o.failureReason).toContain('full');
    expect(await prisma.studentEnrollment.count({ where: { batchId, status: 'active' } })).toBe(2);
    expect(await prisma.studentEnrollment.count({ where: { batchId, studentId: s3.id } })).toBe(0);
    // batch full: naya order nahi
    const s4 = await newStudent();
    expect((await buy(s4.tok).expect(409)).body.error.code).toBe('BATCH_FULL');
  });

  it('price follows the chosen plan (full amount of an EMI plan), and turning it off hides Buy', async () => {
    await patchBatch(ba, { capacity: 10, onlineFeePlanId: emiPlan }).expect(200);
    const s = await newStudent();
    const r = await buy(s.tok).expect(201);
    expect(r.body.data.order.amount).toBe('22000.00');
    const payId = rzp.pay(r.body.data.checkout.orderId);
    await verify(s.tok, r.body.data.checkout.orderId, payId).expect(200);
    const acc = await prisma.studentFeeAccount.findFirstOrThrow({
      where: { enrollment: { batchId, studentId: s.id } },
      include: { installments: true },
    });
    expect(acc.status).toBe('settled');
    expect(acc.installments.every((i) => i.status === 'paid')).toBe(true);

    // EMI: student chooses the EMI plan and pays only installment 1 -> enrolled now, rest due later
    await patchBatch(ba, { onlineFeePlanId: fullPlan }).expect(200);
    const se = await newStudent();
    const plans = (await listing(se.tok)).feePlans as { id: string; firstInstallment: string }[];
    expect(plans.find((p) => p.id === emiPlan)?.firstInstallment).toBe('11000.00');
    const wrong = await http(app)
      .post('/api/v1/finance/online-payments/batch-orders')
      .set(auth(se.tok))
      .send({ batchId, feePlanId: otherPlan, payment: 'first_installment' })
      .expect(404);
    expect(wrong.body.error.message).toContain('Fee plan');
    const er = await http(app)
      .post('/api/v1/finance/online-payments/batch-orders')
      .set(auth(se.tok))
      .send({ batchId, feePlanId: emiPlan, payment: 'first_installment' })
      .expect(201);
    expect(er.body.data.order.amount).toBe('11000.00');
    const ep = rzp.pay(er.body.data.checkout.orderId);
    expect(
      (await verify(se.tok, er.body.data.checkout.orderId, ep).expect(200)).body.data.status,
    ).toBe('paid');
    const ea = await prisma.studentFeeAccount.findFirstOrThrow({
      where: { enrollment: { batchId, studentId: se.id, status: 'active' } },
      include: { installments: { orderBy: { seq: 'asc' } } },
    });
    expect(ea.status).toBe('open');
    expect(ea.balanceAmount.toFixed(2)).toBe('11000.00');
    expect(ea.installments.map((i) => i.status)).toEqual(['paid', 'pending']);
    // rest of the EMI from the normal Fees flow
    const next = await http(app)
      .post('/api/v1/finance/online-payments/orders')
      .set(auth(se.tok))
      .send({ feeAccountId: ea.id })
      .expect(201);
    expect(next.body.data.order.amount).toBe('11000.00');

    // Online admission toggle off: open batch is still payable with the course's plans
    await patchBatch(ba, { onlineAdmission: false }).expect(200);
    const s5 = await newStudent();
    expect((await listing(s5.tok)).batches[0].onlineAdmission).toMatchObject({ available: true });

    // Pending admission request -> paying confirms it automatically (no admin step)
    const reqId = (
      await http(app)
        .post('/api/v1/me/admission-requests')
        .set(auth(s5.tok))
        .send({ courseId })
        .expect(201)
    ).body.data.id as string;
    const o5 = (
      await http(app)
        .post('/api/v1/finance/online-payments/batch-orders')
        .set(auth(s5.tok))
        .send({ batchId, feePlanId: emiPlan, payment: 'first_installment' })
        .expect(201)
    ).body.data.checkout.orderId as string;
    await verify(s5.tok, o5, rzp.pay(o5)).expect(200);
    const ar = await prisma.admissionRequest.findUniqueOrThrow({ where: { id: reqId } });
    expect(ar).toMatchObject({ status: 'approved', batchId });
    expect(ar.enrollmentId).toBeTruthy();
  });

  it('DB guard: online admission cannot be on without a plan', async () => {
    await expect(
      prisma.batch.update({
        where: { id: batchId },
        data: { onlineAdmission: true, onlineFeePlanId: null },
      }),
    ).rejects.toThrow(/batches_online_admission_needs_plan/);
  });
});
