import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const key = () => `k-${rnd()}-${rnd()}`;
const DAY = 86_400_000;
const ymdPlus = (d: number) =>
  new Date(Date.parse(new Date().toISOString().slice(0, 10)) + d * DAY).toISOString().slice(0, 10);

describe('Payments: collect, receipt, void, refund, cash closing (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, baAB: Tokens, saB: Tokens, stuT: Tokens;
  let accountId: string;
  let enrollmentId: string;

  const pay = (t: Tokens, k: string | null, body: Record<string, unknown>) => {
    const r = http(app).post('/api/v1/payments').set(auth(t));
    if (k) r.set('Idempotency-Key', k);
    return r.send(body);
  };
  const account = async () =>
    (await http(app).get(`/api/v1/fee-accounts/${accountId}`).set(auth(saA)).expect(200)).body
      .data as {
      paidAmount: string;
      balanceAmount: string;
      status: string;
      installments: { seq: number; amountPaid: string; status: string }[];
    };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'pya');
    B = await createWorld(prisma, 'pyb');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baAB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    const courseId = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(saA))
        .send({ code: `P${rnd()}`, title: 'Web', baseFee: 24000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const planId = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(saA))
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
    const batchId = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(baA))
        .send({
          branchId: A.branchA,
          code: 'PA1',
          name: 'Batch PA1',
          startDate: ymdPlus(0),
          capacity: 50,
          schedule: { days: ['MON'], start: '07:00', end: '09:00' },
          courseIds: [courseId],
        })
        .expect(201)
    ).body.data.id as string;
    const email = `pay-${rnd()}@a.test`;
    const s = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(baA))
        .send({ branchId: A.branchA, fullName: 'Pay Student', email })
        .expect(201)
    ).body.data as { student: { id: string }; temporaryPassword: string };
    const e = await http(app)
      .post('/api/v1/enrollments')
      .set(auth(baA))
      .send({ studentId: s.student.id, batchId, feePlanId: planId })
      .expect(201);
    accountId = e.body.data.feeAccount.id;
    enrollmentId = e.body.data.id;
    stuT = await login(app, A, { email, password: s.temporaryPassword } as never);
  });

  afterAll(async () => {
    await app.close();
  });

  it('collect: key required, idempotent replay, oldest EMI first, receipt number', async () => {
    const miss = await pay(baA, null, { feeAccountId: accountId, amount: 1000, mode: 'cash' });
    expect(miss.status).toBe(422);
    expect(miss.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const k = key();
    const body = { feeAccountId: accountId, amount: 10000, mode: 'cash' };
    const r1 = await pay(baA, k, body).expect(201);
    expect(r1.body.data).toMatchObject({ amount: '10000.00', status: 'success' });
    expect(r1.body.data.receiptNo).toMatch(/^RCP-.+-\d{4}-00001$/);
    expect(
      r1.body.data.allocations.map((a: { seq: number; amount: string }) => [a.seq, a.amount]),
    ).toEqual([
      [1, '8000.00'],
      [2, '2000.00'],
    ]);
    const r2 = await pay(baA, k, body).expect(200);
    expect(r2.headers['idempotent-replayed']).toBe('true');
    expect(r2.body.data.id).toBe(r1.body.data.id);
    const reuse = await pay(baA, k, { ...body, amount: 500 }).expect(409);
    expect(reuse.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    const acc = await account();
    expect(acc).toMatchObject({ paidAmount: '10000.00', balanceAmount: '14000.00' });
    expect(acc.installments.map((i) => i.status)).toEqual(['paid', 'partial', 'pending']);

    const over = await pay(baA, key(), { feeAccountId: accountId, amount: 14001, mode: 'cash' });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('AMOUNT_EXCEEDS_BALANCE');
  });

  it('UPI needs a reference and the same UTR cannot be used twice', async () => {
    const noRef = await pay(baA, key(), { feeAccountId: accountId, amount: 1000, mode: 'upi' });
    expect(noRef.body.error.code).toBe('UPI_REFERENCE_REQUIRED');
    const utr = `UTR${rnd()}`;
    await pay(baA, key(), {
      feeAccountId: accountId,
      amount: 1000,
      mode: 'upi',
      upiReference: utr,
    }).expect(201);
    const dup = await pay(baA, key(), {
      feeAccountId: accountId,
      amount: 1000,
      mode: 'upi',
      upiReference: utr.toLowerCase(),
    }).expect(409);
    expect(dup.body.error.code).toBe('DUPLICATE_UPI_REFERENCE');
  });

  it('scope: other branch / tenant cannot collect or read; student reads own receipt', async () => {
    await pay(baAB, key(), { feeAccountId: accountId, amount: 100, mode: 'cash' }).expect(404);
    await pay(saB, key(), { feeAccountId: accountId, amount: 100, mode: 'cash' }).expect(404);
    const list = await http(app)
      .get(`/api/v1/payments?feeAccountId=${accountId}`)
      .set(auth(stuT))
      .expect(200);
    expect(list.body.data.length).toBe(2);
    const id = list.body.data[0].id as string;
    await http(app).get(`/api/v1/payments/${id}`).set(auth(saB)).expect(404);
    const pdf = await http(app)
      .get(`/api/v1/payments/${id}/receipt.pdf`)
      .set(auth(stuT))
      .expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('void: SA only, restores EMI and balance', async () => {
    const p = await pay(baA, key(), { feeAccountId: accountId, amount: 500, mode: 'cash' }).expect(
      201,
    );
    await http(app)
      .post(`/api/v1/payments/${p.body.data.id}/void`)
      .set(auth(baA))
      .send({ reason: 'wrong' })
      .expect(403);
    const v = await http(app)
      .post(`/api/v1/payments/${p.body.data.id}/void`)
      .set(auth(saA))
      .send({ reason: 'Galat entry' })
      .expect(200);
    expect(v.body.data.status).toBe('voided');
    expect((await account()).balanceAmount).toBe('13000.00');
    const again = await http(app)
      .post(`/api/v1/payments/${p.body.data.id}/void`)
      .set(auth(saA))
      .send({ reason: 'again' })
      .expect(422);
    expect(again.body.error.code).toBe('PAYMENT_NOT_VOIDABLE');
  });

  it('refund: request -> approve -> paid; one open at a time; dropped enrollment -> refunded', async () => {
    const p = (
      await http(app)
        .get(`/api/v1/payments?feeAccountId=${accountId}&mode=cash&status=success`)
        .set(auth(saA))
    ).body.data[0] as { id: string };
    const big = await http(app)
      .post(`/api/v1/payments/${p.id}/refunds`)
      .set(auth(baA))
      .send({ amount: 10001, reason: 'too much' })
      .expect(422);
    expect(big.body.error.code).toBe('REFUND_EXCEEDS_PAYMENT');
    const r = await http(app)
      .post(`/api/v1/payments/${p.id}/refunds`)
      .set(auth(baA))
      .send({ amount: 3000, reason: 'Course chhod diya' })
      .expect(201);
    const open = await http(app)
      .post(`/api/v1/payments/${p.id}/refunds`)
      .set(auth(baA))
      .send({ amount: 100, reason: 'second' })
      .expect(409);
    expect(open.body.error.code).toBe('REFUND_ALREADY_OPEN');
    await http(app).post(`/api/v1/refunds/${r.body.data.id}/approve`).set(auth(baA)).expect(403);
    const early = await http(app)
      .post(`/api/v1/refunds/${r.body.data.id}/mark-paid`)
      .set(auth(saA))
      .expect(422);
    expect(early.body.error.code).toBe('REFUND_INVALID_STATE');
    await http(app).post(`/api/v1/refunds/${r.body.data.id}/approve`).set(auth(saA)).expect(200);

    await prisma.studentEnrollment.update({
      where: { id: enrollmentId },
      data: { status: 'dropped' },
    });
    const paid = await http(app)
      .post(`/api/v1/refunds/${r.body.data.id}/mark-paid`)
      .set(auth(saA))
      .expect(200);
    expect(paid.body.data.status).toBe('paid');
    const acc = await account();
    expect(acc).toMatchObject({
      paidAmount: '8000.00',
      balanceAmount: '16000.00',
      status: 'refunded',
    });
    // aakhri EMI se pehle wapas: EMI2 ka 2000 + EMI1 ka 1000
    expect(acc.installments.map((i) => [i.amountPaid, i.status])).toEqual([
      ['7000.00', 'partial'],
      ['1000.00', 'partial'],
      ['0.00', 'pending'],
    ]);
    // refund wala payment void nahi
    const nv = await http(app)
      .post(`/api/v1/payments/${p.id}/void`)
      .set(auth(saA))
      .send({ reason: 'x x x' })
      .expect(422);
    expect(nv.body.error.code).toBe('PAYMENT_HAS_REFUND');
  });

  it('cash closing: expected = cash in - cash refunds; once per day; future blocked', async () => {
    const exp = await http(app)
      .get(`/api/v1/cash-closings/expected?branchId=${A.branchA}`)
      .set(auth(baA))
      .expect(200);
    expect(exp.body.data).toMatchObject({
      cashCollected: '10000.00',
      cashRefunded: '3000.00',
      expectedCash: '7000.00',
    });
    const day = exp.body.data.businessDate as string;
    const fut = await http(app)
      .post('/api/v1/cash-closings')
      .set(auth(baA))
      .send({ branchId: A.branchA, businessDate: ymdPlus(2), countedCash: 0 })
      .expect(422);
    expect(fut.body.error.code).toBe('FUTURE_DATE');
    await http(app)
      .post('/api/v1/cash-closings')
      .set(auth(baAB))
      .send({ branchId: A.branchA, businessDate: day, countedCash: 0 })
      .expect(403);
    const c = await http(app)
      .post('/api/v1/cash-closings')
      .set(auth(baA))
      .send({ branchId: A.branchA, businessDate: day, countedCash: 6900 })
      .expect(201);
    expect(c.body.data).toMatchObject({
      expectedCash: '7000.00',
      countedCash: '6900.00',
      difference: '-100.00',
    });
    const dup = await http(app)
      .post('/api/v1/cash-closings')
      .set(auth(baA))
      .send({ branchId: A.branchA, businessDate: day, countedCash: 7000 })
      .expect(409);
    expect(dup.body.error.code).toBe('CASH_ALREADY_CLOSED');
  });
});
