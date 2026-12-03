import type { NestExpressApplication } from '@nestjs/platform-express';
import ExcelJS from 'exceljs';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const DAY = 86_400_000;
const ymdPlus = (d: number) =>
  new Date(new Date(new Date().toISOString().slice(0, 10)).getTime() + d * DAY)
    .toISOString()
    .slice(0, 10);
type Inst = { seq: number; dueDate: string; amountDue: string; amountPaid: string; status: string };
type Account = { balanceAmount: string; paidAmount: string; installments: Inst[] };

describe('Per-student EMI: change the pending schedule of one student (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, baA: Tokens, baB: Tokens, trA: Tokens;
  let accountId: string, otherAccountId: string;

  const api = (m: 'get' | 'post' | 'put', path: string, t: Tokens) =>
    http(app)[m](`/api/v1${path}`).set(auth(t));
  const account = async () =>
    (await api('get', `/fee-accounts/${accountId}`, sa).expect(200)).body.data as Account;
  const restructure = (
    t: Tokens,
    id: string,
    installments: { dueDate: string; amount: number }[],
  ) =>
    api('put', `/fee-accounts/${id}/schedule`, t).send({ installments, reason: 'Parent request' });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'frs');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    trA = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    const courseId = (
      await api('post', '/courses', baA)
        .send({
          code: `RS${rnd()}`.slice(0, 10),
          title: 'Six Month Course',
          baseFee: 12000,
          status: 'published',
        })
        .expect(201)
    ).body.data.id;
    const planId = (
      await api('post', '/fee-plans', baA)
        .send({
          courseId,
          name: '3 EMI',
          totalAmount: 12000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 4000 },
            { seq: 2, dueAfterDays: 30, amount: 4000 },
            { seq: 3, dueAfterDays: 60, amount: 4000 },
          ],
        })
        .expect(201)
    ).body.data.id;
    const batchId = (
      await api('post', '/batches', baA)
        .send({
          branchId: A.branchA,
          code: `R${rnd()}`.slice(0, 8),
          name: 'Batch',
          startDate: ymdPlus(0),
          courseIds: [courseId],
        })
        .expect(201)
    ).body.data.id;
    const enrol = async () => {
      const s = (
        await api('post', '/students', baA)
          .send({ branchId: A.branchA, fullName: 'EMI Student', email: `rs-${rnd()}@a.test` })
          .expect(201)
      ).body.data.student.id;
      return (
        await api('post', '/enrollments', baA)
          .send({ studentId: s, batchId, feePlanId: planId })
          .expect(201)
      ).body.data.feeAccount.id as string;
    };
    accountId = await enrol();
    otherAccountId = await enrol();
  });

  afterAll(async () => {
    await app.close();
  });

  it('after a part payment, the pending fee can be split into any number of EMIs for this student only', async () => {
    await api('post', '/payments', baA)
      .set('Idempotency-Key', `k-${rnd()}`)
      .send({ feeAccountId: accountId, amount: 5000, mode: 'cash' })
      .expect(201);
    // EMI 1 paid (4000), EMI 2 partial (1000 of 4000), EMI 3 pending -> 7000 pending

    const bad = await restructure(baA, accountId, [{ dueDate: ymdPlus(5), amount: 6000 }]).expect(
      422,
    );
    expect(bad.body.error.code).toBe('INSTALLMENT_TOTAL_MISMATCH');
    await restructure(baA, accountId, [
      { dueDate: ymdPlus(10), amount: 1000 },
      { dueDate: ymdPlus(5), amount: 6000 },
    ]).expect(422);
    const past = await restructure(baA, accountId, [{ dueDate: ymdPlus(-1), amount: 7000 }]).expect(
      422,
    );
    expect(past.body.error.code).toBe('RESCHEDULE_BACKWARD');

    const plan = [1500, 1500, 1500, 1500, 1000].map((amount, k) => ({
      dueDate: ymdPlus(10 + k * 30),
      amount,
    }));
    await restructure(baA, accountId, plan).expect(200);
    const a = await account();
    expect(a.balanceAmount).toBe('7000.00');
    expect(a.paidAmount).toBe('5000.00');
    expect(a.installments.map((i) => [i.seq, i.amountDue, i.amountPaid, i.status])).toEqual([
      [1, '4000.00', '4000.00', 'paid'],
      [2, '1000.00', '1000.00', 'paid'],
      [3, '1500.00', '0.00', 'pending'],
      [4, '1500.00', '0.00', 'pending'],
      [5, '1500.00', '0.00', 'pending'],
      [6, '1500.00', '0.00', 'pending'],
      [7, '1000.00', '0.00', 'pending'],
    ]);
    expect(
      await prisma.auditLog.count({
        where: { action: 'fee_schedule.restructured', entityId: accountId },
      }),
    ).toBe(1);

    // the other student of the same plan is untouched
    const other = (await api('get', `/fee-accounts/${otherAccountId}`, sa).expect(200)).body
      .data as Account;
    expect(other.installments.map((i) => i.amountDue)).toEqual(['4000.00', '4000.00', '4000.00']);

    // the new EMIs still take payments
    await api('post', '/payments', baA)
      .set('Idempotency-Key', `k-${rnd()}`)
      .send({ feeAccountId: accountId, amount: 1500, mode: 'cash' })
      .expect(201);
    expect((await account()).installments.find((i) => i.seq === 3)?.status).toBe('paid');
  });

  it('other branch admin and trainers cannot change it', async () => {
    await restructure(baB, otherAccountId, [{ dueDate: ymdPlus(5), amount: 12000 }]).expect(404);
    await restructure(trA, otherAccountId, [{ dueDate: ymdPlus(5), amount: 12000 }]).expect(403);
    await restructure(sa, otherAccountId, [{ dueDate: ymdPlus(5), amount: 12000 }]).expect(200);
  });

  it('finance Excel: all sheets with data; branch admin gets own branch only; trainer refused', async () => {
    const xlsx = async (t: Tokens, status = 200) => {
      const r = await http(app)
        .get(`/api/v1/reports/finance/export.xlsx?from=${ymdPlus(-1)}&to=${ymdPlus(0)}`)
        .set(auth(t))
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(status);
      if (status !== 200) return null;
      expect(r.headers['content-type']).toContain('spreadsheetml');
      expect(r.headers['content-disposition']).toContain('.xlsx');
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(r.body as never);
      return wb;
    };
    const wb = (await xlsx(sa))!;
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Summary',
      'Payments',
      'Student fees',
      'EMIs',
      'Expenses',
      'Refunds',
      'Discounts',
    ]);
    const pay = wb.getWorksheet('Payments')!;
    expect(pay.getRow(1).getCell(1).value).toBe('Date');
    expect(pay.rowCount - 1).toBeGreaterThanOrEqual(2);
    const fees = wb.getWorksheet('Student fees')!;
    const rows = fees.getSheetValues().slice(2) as unknown[][];
    expect(rows.length).toBe(2);
    const emis = wb.getWorksheet('EMIs')!;
    const partial = (emis.getSheetValues().slice(2) as unknown[][]).filter(
      (r) => r[12] === 'pending',
    );
    expect(partial.length).toBeGreaterThan(0);

    const other = (await xlsx(baB))!;
    expect(other.getWorksheet('Student fees')!.rowCount).toBe(1); // header only
    expect(other.getWorksheet('Payments')!.rowCount).toBe(1);
    await xlsx(trA, 403);
  });
});
