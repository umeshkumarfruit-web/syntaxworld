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

/**
 * Fake Razorpay (in-memory). Asli network call kabhi nahi.
 * Har order / payment us keyId ke saath yaad rehta hai jisse bana, taaki branch routing check ho.
 */
class FakeRazorpay {
  orders = new Map<string, { id: string; amount: number; keyId: string; notes: unknown }>();
  payments = new Map<string, FakePay>();
  down = false;

  async checkCredentials() {
    return { ok: true as const };
  }
  async createOrder(
    c: RzpCreds,
    o: { amountPaise: number; receipt: string; notes: Record<string, string> },
  ) {
    if (this.down) throw new RazorpayError(0, 'unreachable');
    const id = `order_${rid()}`;
    this.orders.set(id, { id, amount: o.amountPaise, keyId: c.keyId, notes: o.notes });
    return { id, amount: o.amountPaise, currency: 'INR', status: 'created' as const };
  }
  /** Student ne checkout par pay kiya (test helper) */
  pay(orderId: string, status: FakePay['status'] = 'captured', amount?: number): string {
    const o = this.orders.get(orderId);
    if (!o) throw new Error('no such order');
    const id = `pay_${rid()}`;
    this.payments.set(id, {
      id,
      order_id: orderId,
      amount: amount ?? o.amount,
      currency: 'INR',
      status,
      method: 'upi',
      error_description: status === 'failed' ? 'Payment declined by bank' : null,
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
    return [...this.payments.values()]
      .filter((p) => p.order_id === orderId && p.keyId === c.keyId)
      .map((p) => ({ ...p }));
  }
  async capturePayment(c: RzpCreds, id: string) {
    const p = this.payments.get(id);
    if (!p || p.keyId !== c.keyId) throw new RazorpayError(400, 'BAD_REQUEST_ERROR');
    p.status = 'captured';
    return { ...p };
  }
}

const SECRET_A = 'goodSecretBranchA12345';
const SECRET_B = 'goodSecretBranchB67890';
const HOOK_A = 'whsec-branch-a-online-1';
const HOOK_B = 'whsec-branch-b-online-2';

describe('Phase 9 M2: student online payments (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const rzp = new FakeRazorpay();
  let A: World;
  let sa: Tokens, baA: Tokens, baB: Tokens, tr: Tokens, stuA: Tokens, stuB: Tokens, stuA2: Tokens;
  let accA: string; // Branch A fee account (stuA)
  let accB: string; // Branch B fee account (stuB)
  let accA2: string; // Branch A, doosra student
  let gwA: string, gwB: string;
  const keyA = `rzp_test_${rid()}`;
  const keyB = `rzp_test_${rid()}`;
  const base = '/api/v1/finance/online-payments';

  const order = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post(`${base}/orders`).set(auth(t)).send(body);
  const verify = (t: Tokens, orderId: string, payId: string, secret: string) =>
    http(app)
      .post(`${base}/verify`)
      .set(auth(t))
      .send({
        razorpayOrderId: orderId,
        razorpayPaymentId: payId,
        razorpaySignature: hmac(`${orderId}|${payId}`, secret),
      });
  const hook = (
    gw: string,
    secret: string,
    event: string,
    payId: string,
    eventId = `evt_${rid()}`,
  ) => {
    const p = rzp.payments.get(payId)!;
    const { keyId: _k, ...entity } = p;
    const raw = JSON.stringify({ entity: 'event', event, payload: { payment: { entity } } });
    return http(app)
      .post(`/api/v1/finance/webhooks/razorpay/${gw}`)
      .set('Content-Type', 'application/json')
      .set('X-Razorpay-Signature', hmac(raw, secret))
      .set('X-Razorpay-Event-Id', eventId)
      .send(raw);
  };
  const balance = async (id: string) =>
    (await prisma.studentFeeAccount.findUniqueOrThrow({ where: { id } })).balanceAmount.toFixed(2);
  const onlinePayments = (orderId: string) =>
    prisma.payment.count({ where: { gatewayOrderId: orderId } });

  async function connect(
    t: Tokens,
    branchId: string,
    keyId: string,
    secret: string,
    hookSecret: string,
  ) {
    const id = (
      await http(app)
        .post('/api/v1/finance/gateway-accounts')
        .set(auth(t))
        .send({ branchId, env: 'test', keyId, keySecret: secret, webhookSecret: hookSecret })
        .expect(201)
    ).body.data.id as string;
    await http(app).post(`/api/v1/finance/gateway-accounts/${id}/verify`).set(auth(t)).expect(200);
    return id;
  }
  const activate = (t: Tokens, id: string) =>
    http(app).post(`/api/v1/finance/gateway-accounts/${id}/activate`).set(auth(t)).expect(200);

  async function student(t: Tokens, branchId: string, batchId: string, planId: string) {
    const email = `on-${num()}@a.test`;
    const s = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(t))
        .send({ branchId, fullName: 'Online Student', email })
        .expect(201)
    ).body.data as { student: { id: string }; temporaryPassword: string };
    const e = await http(app)
      .post('/api/v1/enrollments')
      .set(auth(t))
      .send({ studentId: s.student.id, batchId, feePlanId: planId })
      .expect(201);
    const tok = await login(app, A, { email, password: s.temporaryPassword } as never);
    return { account: e.body.data.feeAccount.id as string, tok };
  }

  async function batch(t: Tokens, branchId: string, courseId: string, code: string) {
    return (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(t))
        .send({
          branchId,
          code,
          name: `Batch ${code}`,
          startDate: ymdPlus(0),
          capacity: 50,
          schedule: { days: ['MON'], start: '07:00', end: '09:00' },
          courseIds: [courseId],
        })
        .expect(201)
    ).body.data.id as string;
  }

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: RazorpayClient, useValue: rzp }]);
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p9on');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    tr = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));

    const courseId = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `ON${num()}`, title: 'Web', baseFee: 24000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const planId = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(sa))
        .send({
          courseId,
          name: '3 EMI',
          totalAmount: 24000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 8000 },
            { seq: 2, dueAfterDays: 30, amount: 8000 },
            { seq: 3, dueAfterDays: 60, amount: 8000 },
          ],
        })
        .expect(201)
    ).body.data.id as string;
    const batchA = await batch(baA, A.branchA, courseId, 'ONA');
    const batchB = await batch(baB, A.branchB, courseId, 'ONB');
    ({ account: accA, tok: stuA } = await student(baA, A.branchA, batchA, planId));
    ({ account: accA2, tok: stuA2 } = await student(baA, A.branchA, batchA, planId));
    ({ account: accB, tok: stuB } = await student(baB, A.branchB, batchB, planId));

    gwA = await connect(baA, A.branchA, keyA, SECRET_A, HOOK_A);
    await activate(baA, gwA);
    gwB = await connect(baB, A.branchB, keyB, SECRET_B, HOOK_B); // abhi activate nahi
  });

  afterAll(async () => {
    await app.close();
  });

  it('branch without an active gateway: clear 409, no Razorpay call', async () => {
    const before = rzp.orders.size;
    const r = await order(stuB, { feeAccountId: accB }).expect(409);
    expect(r.body.error.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');
    expect(rzp.orders.size).toBe(before);

    // app ko pehle se pata: kis account par "Pay online" dikhana hai
    const feesB = await http(app).get('/api/v1/me/fees').set(auth(stuB)).expect(200);
    expect(feesB.body.data.accounts[0].onlinePaymentAvailable).toBe(false);
    const feesA = await http(app).get('/api/v1/me/fees').set(auth(stuA)).expect(200);
    expect(feesA.body.data.accounts[0].onlinePaymentAvailable).toBe(true);
  });

  it('trainer is denied; staff and other students cannot order on someone else’s account', async () => {
    await order(tr, { feeAccountId: accA }).expect(403);
    await order(baA, { feeAccountId: accA }).expect(404);
    await order(stuA2, { feeAccountId: accA }).expect(404);
  });

  it('client cannot choose the branch; amount rules are enforced by the server', async () => {
    await order(stuA, { feeAccountId: accA, branchId: A.branchB }).expect(400);
    const over = await order(stuA, { feeAccountId: accA, amount: 24001 }).expect(422);
    expect(over.body.error.code).toBe('AMOUNT_EXCEEDS_BALANCE');
    const small = await order(stuA, { feeAccountId: accA, amount: 50 }).expect(422);
    expect(small.body.error.code).toBe('AMOUNT_TOO_SMALL');
  });

  let o1: string;

  it('order uses the branch account keys and defaults to the next installment; double tap reuses it', async () => {
    const r = await order(stuA, { feeAccountId: accA }).expect(201);
    const d = r.body.data;
    o1 = d.checkout.orderId;
    expect(d.reused).toBe(false);
    expect(d.order).toMatchObject({ amount: '8000.00', status: 'created' });
    expect(d.order.branch.id).toBe(A.branchA);
    expect(d.checkout).toMatchObject({ keyId: keyA, amount: 800000, currency: 'INR' });
    expect(JSON.stringify(r.body)).not.toContain(SECRET_A);
    expect(rzp.orders.get(o1)!.keyId).toBe(keyA);

    const again = await order(stuA, { feeAccountId: accA }).expect(201);
    expect(again.body.data.reused).toBe(true);
    expect(again.body.data.checkout.orderId).toBe(o1);

    // Keys changed after the order: an old order would fail in Checkout ("Something went wrong")
    // with the new key, so a fresh one is made instead of reusing it.
    const gw = await prisma.paymentGatewayAccount.findFirstOrThrow({
      where: { branchId: A.branchA, status: 'active' },
    });
    await prisma.paymentGatewayAccount.update({
      where: { id: gw.id },
      data: { secretsUpdatedAt: new Date() },
    });
    const fresh = await order(stuA, { feeAccountId: accA }).expect(201);
    expect(fresh.body.data.reused).toBe(false);
    expect(fresh.body.data.checkout.orderId).not.toBe(o1);
    // keep the rest of this suite on o1
    await prisma.gatewayOrder.update({
      where: { providerOrderId: fresh.body.data.checkout.orderId },
      data: { status: 'expired' },
    });
    await prisma.paymentGatewayAccount.update({
      where: { id: gw.id },
      data: { secretsUpdatedAt: gw.secretsUpdatedAt },
    });
  });

  it('rejects a forged signature: nothing is paid', async () => {
    const payId = rzp.pay(o1);
    const r = await verify(stuA, o1, payId, 'wrong-secret').expect(422);
    expect(r.body.error.code).toBe('INVALID_PAYMENT_SIGNATURE');
    expect(await onlinePayments(o1)).toBe(0);
    expect(await balance(accA)).toBe('24000.00');
    rzp.payments.delete(payId);
  });

  let pay1: string;

  it('verify: signature + Razorpay status -> payment, allocation, receipt (idempotent)', async () => {
    pay1 = rzp.pay(o1);
    const r = await verify(stuA, o1, pay1, SECRET_A).expect(200);
    expect(r.body.data).toMatchObject({ status: 'paid', providerPaymentId: pay1, method: 'upi' });
    expect(r.body.data.receiptNo).toMatch(/^RCP-BRA-\d{4}-\d{5}$/);
    expect(await balance(accA)).toBe('16000.00');

    const p = await prisma.payment.findFirstOrThrow({ where: { gatewayOrderId: o1 } });
    expect(p).toMatchObject({
      mode: 'online',
      status: 'success',
      gatewayAccountId: gwA,
      branchId: A.branchA,
    });
    expect(p.collectedById).toBeNull();

    // dobara verify + duplicate webhook: koi naya payment nahi
    await verify(stuA, o1, pay1, SECRET_A).expect(200);
    await hook(gwA, HOOK_A, 'payment.captured', pay1).expect(200);
    await hook(gwA, HOOK_A, 'order.paid', pay1).expect(200);
    expect(await onlinePayments(o1)).toBe(1);
    expect(await balance(accA)).toBe('16000.00');

    // student ko notification
    const n = await http(app).get('/api/v1/me/notifications').set(auth(stuA)).expect(200);
    expect(JSON.stringify(n.body)).toContain('Payment received');
  });

  it('webhook: bad signature 422, unknown account 404, same event id is a no-op', async () => {
    await hook(gwA, 'not-the-secret', 'payment.captured', pay1).expect(422);
    await hook('00000000-0000-4000-8000-000000000000', HOOK_A, 'payment.captured', pay1).expect(
      404,
    );
    // Branch B ke secret se Branch A ke URL par: invalid
    await hook(gwA, HOOK_B, 'payment.captured', pay1).expect(422);

    const evt = `evt_${rid()}`;
    const r1 = await hook(gwA, HOOK_A, 'payment.captured', pay1, evt).expect(200);
    const r2 = await hook(gwA, HOOK_A, 'payment.captured', pay1, evt).expect(200);
    expect(r1.body.duplicate).toBe(false);
    expect(r2.body.duplicate).toBe(true);
    expect(await prisma.gatewayEvent.count({ where: { eventId: evt } })).toBe(1);
  });

  it('webhook alone completes a payment (app closed after paying)', async () => {
    const id = (await order(stuA, { feeAccountId: accA, amount: 1000 }).expect(201)).body.data
      .checkout.orderId as string;
    const payId = rzp.pay(id);
    await hook(gwA, HOOK_A, 'payment.captured', payId).expect(200);
    const o = await prisma.gatewayOrder.findUniqueOrThrow({ where: { providerOrderId: id } });
    expect(o.status).toBe('paid');
    expect(await balance(accA)).toBe('15000.00');
    const ev = await prisma.gatewayEvent.findFirstOrThrow({
      where: { gatewayAccountId: gwA, paymentId: o.paymentId },
    });
    expect(ev.processedAt).not.toBeNull();
  });

  it('verify and webhook racing: exactly one payment', async () => {
    const id = (await order(stuA, { feeAccountId: accA, amount: 2000 }).expect(201)).body.data
      .checkout.orderId as string;
    const payId = rzp.pay(id);
    const results = await Promise.all([
      verify(stuA, id, payId, SECRET_A),
      hook(gwA, HOOK_A, 'payment.captured', payId),
      hook(gwA, HOOK_A, 'order.paid', payId),
      verify(stuA, id, payId, SECRET_A),
    ]);
    for (const r of results) expect(r.status).toBe(200);
    expect(await onlinePayments(id)).toBe(1);
    expect(await balance(accA)).toBe('13000.00');
  });

  it('failed attempt, then a later capture is picked up by reconcile; authorized gets captured', async () => {
    const id = (await order(stuA, { feeAccountId: accA, amount: 500 }).expect(201)).body.data;
    const fail = rzp.pay(id.checkout.orderId, 'failed');
    await hook(gwA, HOOK_A, 'payment.failed', fail).expect(200);
    let o = await prisma.gatewayOrder.findUniqueOrThrow({ where: { id: id.order.id } });
    expect(o.status).toBe('failed');
    expect(o.failureReason).toContain('declined');

    rzp.pay(id.checkout.orderId, 'authorized'); // auto-capture band wala case
    const r = await http(app).post(`${base}/${id.order.id}/reconcile`).set(auth(stuA)).expect(200);
    expect(r.body.data.status).toBe('paid');
    o = await prisma.gatewayOrder.findUniqueOrThrow({ where: { id: id.order.id } });
    expect(rzp.payments.get(o.providerPaymentId!)!.status).toBe('captured');
    expect(await balance(accA)).toBe('12500.00');
  });

  it('money captured after fees changed -> needs_review, no over-payment', async () => {
    const d = (await order(stuA2, { feeAccountId: accA2, amount: 24000 }).expect(201)).body.data;
    // isi beech branch par poora cash jama ho gaya
    await http(app)
      .post('/api/v1/payments')
      .set(auth(baA))
      .set('Idempotency-Key', `k-${num()}-${num()}`)
      .send({ feeAccountId: accA2, amount: 24000, mode: 'cash' })
      .expect(201);
    const payId = rzp.pay(d.checkout.orderId);
    const r = await verify(stuA2, d.checkout.orderId, payId, SECRET_A).expect(200);
    expect(r.body.data.status).toBe('needs_review');
    expect(await onlinePayments(d.checkout.orderId)).toBe(0);
    expect(await balance(accA2)).toBe('0.00');
    const n = await http(app).get('/api/v1/me/notifications').set(auth(baA)).expect(200);
    expect(JSON.stringify(n.body)).toContain('Online payment needs review');
  });

  it('Branch B student pays into Branch B account (never Branch A)', async () => {
    await activate(baB, gwB);
    const d = (await order(stuB, { feeAccountId: accB }).expect(201)).body.data;
    expect(d.checkout.keyId).toBe(keyB);
    expect(rzp.orders.get(d.checkout.orderId)!.keyId).toBe(keyB);
    const payId = rzp.pay(d.checkout.orderId);
    // Branch A ki secret se sign kiya: Branch B ke order par invalid
    await verify(stuB, d.checkout.orderId, payId, SECRET_A).expect(422);
    const ok = await verify(stuB, d.checkout.orderId, payId, SECRET_B).expect(200);
    expect(ok.body.data.status).toBe('paid');
    const p = await prisma.payment.findFirstOrThrow({
      where: { gatewayOrderId: d.checkout.orderId },
    });
    expect(p).toMatchObject({ gatewayAccountId: gwB, branchId: A.branchB });
    expect(ok.body.data.receiptNo).toMatch(/^RCP-BRB-/);
  });

  it('lists are scoped: student sees own, BA sees own branch only', async () => {
    const mine = await http(app).get(base).set(auth(stuA)).expect(200);
    expect(mine.body.data.length).toBeGreaterThan(0);
    expect(mine.body.data.every((o: { feeAccountId: string }) => o.feeAccountId === accA)).toBe(
      true,
    );
    const b = await http(app).get(base).set(auth(baB)).expect(200);
    expect(b.body.data.every((o: { branch: { id: string } }) => o.branch.id === A.branchB)).toBe(
      true,
    );
    const any = (await http(app).get(`${base}?status=paid`).set(auth(baA)).expect(200)).body
      .data[0];
    await http(app).get(`${base}/${any.id}`).set(auth(baB)).expect(404);
    await http(app).get(`${base}/${any.id}`).set(auth(stuB)).expect(404);
    const pending = await http(app).get(`${base}?status=needs_review`).set(auth(sa)).expect(200);
    expect(pending.body.meta.total).toBeGreaterThanOrEqual(1);
  });

  it('Razorpay down: 502 and no order row', async () => {
    rzp.down = true;
    const before = await prisma.gatewayOrder.count({ where: { feeAccountId: accA } });
    const r = await order(stuA, { feeAccountId: accA, amount: 700 }).expect(502);
    expect(r.body.error.code).toBe('GATEWAY_UNREACHABLE');
    expect(await prisma.gatewayOrder.count({ where: { feeAccountId: accA } })).toBe(before);
    rzp.down = false;
  });

  it('DB guards: gateway order amount/account cannot change, rows cannot be deleted', async () => {
    const o = await prisma.gatewayOrder.findFirstOrThrow({ where: { status: 'paid' } });
    await expect(
      prisma.gatewayOrder.update({ where: { id: o.id }, data: { amount: 1 } }),
    ).rejects.toThrow(/GATEWAY_ORDER_IMMUTABLE/);
    await expect(
      prisma.gatewayOrder.update({ where: { id: o.id }, data: { status: 'failed' } }),
    ).rejects.toThrow(/GATEWAY_ORDER_IMMUTABLE/);
    await expect(prisma.gatewayOrder.delete({ where: { id: o.id } })).rejects.toThrow(
      /APPEND_ONLY/,
    );
    const p = await prisma.payment.findUniqueOrThrow({ where: { id: o.paymentId! } });
    await expect(
      prisma.payment.update({ where: { id: p.id }, data: { gatewayPayId: 'pay_swapped123' } }),
    ).rejects.toThrow(/PAYMENT_IMMUTABLE/);
    // online payment bina gateway ke nahi ban sakta
    await expect(
      prisma.payment.create({
        data: {
          instituteId: p.instituteId,
          branchId: p.branchId,
          studentId: p.studentId,
          feeAccountId: p.feeAccountId,
          amount: 1,
          mode: 'online',
          status: 'success',
          idempotencyKey: `x-${num()}-${num()}`,
        },
      }),
    ).rejects.toThrow(/payments_online_needs_gateway/);
  });
});
