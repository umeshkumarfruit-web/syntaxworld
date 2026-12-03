import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
let phoneSeq = 0;
const nextPhone = () =>
  `96${String(rnd()).padStart(8, '0').slice(0, 6)}${String(++phoneSeq).padStart(2, '0')}`;
const DAY = 86_400_000;
const todayUtc = () => new Date(new Date().toISOString().slice(0, 10));
const ymdPlus = (days: number) =>
  new Date(todayUtc().getTime() + days * DAY).toISOString().slice(0, 10);

type Inst = { id: string; seq: number; dueDate: string; amountDue: string; status: string };
type Account = {
  id: string;
  grossAmount: string;
  discountAmount: string;
  netAmount: string;
  balanceAmount: string;
  status: string;
  installments: Inst[];
  discounts: { id: string; status: string; amount: string }[];
  overdueCount: number;
};

describe('Fees: plans, accounts, EMI, discounts (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, baAB: Tokens, trA: Tokens, saB: Tokens;
  let courseId: string, otherCourseId: string, batchId: string, batchBranchB: string;
  let planId: string;

  async function student(t: Tokens, branchId: string, email?: string) {
    const r = await http(app)
      .post('/api/v1/students')
      .set(auth(t))
      .send({
        branchId,
        fullName: `Fee Student ${rnd()}`,
        ...(email ? { email } : { phone: nextPhone() }),
      })
      .expect(201);
    return r.body.data as { student: { id: string }; temporaryPassword: string };
  }

  const enroll = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post('/api/v1/enrollments').set(auth(t)).send(body);
  const account = async (t: Tokens, id: string) =>
    (await http(app).get(`/api/v1/fee-accounts/${id}`).set(auth(t)).expect(200)).body
      .data as Account;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'fea');
    B = await createWorld(prisma, 'feb');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baAB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    trA = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    const mk = async (title: string) =>
      (
        await http(app)
          .post('/api/v1/courses')
          .set(auth(saA))
          .send({ code: `F${rnd()}`, title, baseFee: 24000, status: 'published' })
          .expect(201)
      ).body.data.id as string;
    courseId = await mk('Java Full Stack');
    otherCourseId = await mk('Python');
    const mkBatch = async (t: Tokens, branchId: string, code: string) =>
      (
        await http(app)
          .post('/api/v1/batches')
          .set(auth(t))
          .send({
            branchId,
            code,
            name: `Batch ${code}`,
            startDate: ymdPlus(0),
            capacity: 50,
            schedule: { days: ['MON', 'WED'], start: '07:00', end: '09:00' },
            courseIds: [courseId],
          })
          .expect(201)
      ).body.data.id as string;
    batchId = await mkBatch(baA, A.branchA, 'FA1');
    batchBranchB = await mkBatch(saA, A.branchB, 'FB1');
  });

  afterAll(async () => {
    await app.close();
  });

  // ----------------------------------------------------------------- plans
  it('fee plans: shared course SA only, EMI total must match, seq without gaps, tenant isolated', async () => {
    const body = {
      courseId,
      name: '3 EMI',
      totalAmount: 24000,
      installments: [
        { seq: 1, dueAfterDays: 0, amount: 8000 },
        { seq: 2, dueAfterDays: 30, amount: 8000 },
        { seq: 3, dueAfterDays: 60, amount: 8000 },
      ],
    };
    const res = await http(app).post('/api/v1/fee-plans').set(auth(saA)).send(body).expect(201);
    expect(res.body.data).toMatchObject({ totalAmount: '24000.00', installmentCount: 3 });
    planId = res.body.data.id;

    await http(app).post('/api/v1/fee-plans').set(auth(baA)).send(body).expect(403);
    const mismatch = await http(app)
      .post('/api/v1/fee-plans')
      .set(auth(saA))
      .send({ ...body, totalAmount: 25000 })
      .expect(422);
    expect(mismatch.body.error.code).toBe('INSTALLMENT_TOTAL_MISMATCH');
    const gap = await http(app)
      .post('/api/v1/fee-plans')
      .set(auth(saA))
      .send({
        ...body,
        totalAmount: 16000,
        installments: [
          { seq: 1, dueAfterDays: 0, amount: 8000 },
          { seq: 3, dueAfterDays: 30, amount: 8000 },
        ],
      })
      .expect(422);
    expect(gap.body.error.code).toBe('INVALID_INSTALLMENTS');
    await http(app)
      .post('/api/v1/fee-plans')
      .set(auth(saA))
      .send({ ...body, installments: [{ seq: 1, dueAfterDays: 0, amount: 0.001 }] })
      .expect(400);
    await http(app).post('/api/v1/fee-plans').set(auth(saB)).send(body).expect(404);

    const list = await http(app)
      .get(`/api/v1/fee-plans?courseId=${courseId}`)
      .set(auth(baA))
      .expect(200);
    expect(list.body.meta.total).toBe(2); // auto "Full payment" + 3 EMI
    await http(app).get('/api/v1/fee-plans').set(auth(trA)).expect(403);
    await http(app).get(`/api/v1/fee-plans/${planId}`).set(auth(saB)).expect(404);
  });

  // ----------------------------------------------------- enrollment + EMI
  let accountId: string;
  let stuEmail: string;
  let stu: { student: { id: string }; temporaryPassword: string };

  it('enrollment with feePlanId creates account + EMI copy in one transaction', async () => {
    stuEmail = `fee-${rnd()}@a.test`;
    stu = await student(baA, A.branchA, stuEmail);
    const res = await enroll(baA, {
      studentId: stu.student.id,
      batchId,
      feePlanId: planId,
    }).expect(201);
    expect(res.body.data.feeAccount).toMatchObject({
      netAmount: '24000.00',
      paidAmount: '0.00',
      balanceAmount: '24000.00',
      status: 'open',
    });
    accountId = res.body.data.feeAccount.id;
    const acc = await account(baA, accountId);
    expect(acc.installments.map((i) => [i.seq, i.dueDate, i.amountDue, i.status])).toEqual([
      [1, ymdPlus(0), '8000.00', 'pending'],
      [2, ymdPlus(30), '8000.00', 'pending'],
      [3, ymdPlus(60), '8000.00', 'pending'],
    ]);

    // Plan badalne se is student ka schedule nahi badalta
    await http(app)
      .patch(`/api/v1/fee-plans/${planId}`)
      .set(auth(saA))
      .send({
        totalAmount: 30000,
        installments: [
          { seq: 1, dueAfterDays: 0, amount: 15000 },
          { seq: 2, dueAfterDays: 15, amount: 15000 },
        ],
      })
      .expect(200);
    const same = await account(baA, accountId);
    expect(same.grossAmount).toBe('24000.00');
    expect(same.installments).toHaveLength(3);
    expect(
      await prisma.auditLog.count({
        where: { action: 'fee_plan.amount_changed', entityId: planId },
      }),
    ).toBe(1);
    // wapas 24000 / 3 EMI (aage ke tests ke liye)
    await http(app)
      .patch(`/api/v1/fee-plans/${planId}`)
      .set(auth(saA))
      .send({
        totalAmount: 24000,
        installments: [
          { seq: 1, dueAfterDays: 0, amount: 8000 },
          { seq: 2, dueAfterDays: 30, amount: 8000 },
          { seq: 3, dueAfterDays: 60, amount: 8000 },
        ],
      })
      .expect(200);
  });

  it('wrong course plan / over-limit discount roll back the whole enrollment', async () => {
    const other = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(saA))
        .send({
          courseId: otherCourseId,
          name: 'Full',
          totalAmount: 10000,
          installments: [{ seq: 1, dueAfterDays: 0, amount: 10000 }],
        })
        .expect(201)
    ).body.data.id as string;
    const s = await student(baA, A.branchA);
    const wrong = await enroll(baA, { studentId: s.student.id, batchId, feePlanId: other }).expect(
      422,
    );
    expect(wrong.body.error.code).toBe('FEE_PLAN_COURSE_MISMATCH');
    const over = await enroll(baA, {
      studentId: s.student.id,
      batchId,
      feePlanId: planId,
      discount: { kind: 'percent', value: 30, reason: 'Too much' },
    }).expect(422);
    expect(over.body.error).toMatchObject({
      code: 'DISCOUNT_LIMIT_EXCEEDED',
      details: [{ field: 'value', issue: 'max', limit: '20.00' }],
    });
    expect(await prisma.studentEnrollment.count({ where: { studentId: s.student.id } })).toBe(0);
    await enroll(baA, {
      studentId: s.student.id,
      batchId,
      discount: { kind: 'flat', value: 100, reason: 'No plan' },
    }).expect(422);

    // limit ke andar discount ke saath: 10% = 2400, aakhri EMI se katta hai
    const ok = await enroll(baA, {
      studentId: s.student.id,
      batchId,
      feePlanId: planId,
      discount: { kind: 'percent', value: 10, reason: 'Early bird' },
    }).expect(201);
    const acc = await account(baA, ok.body.data.feeAccount.id);
    expect(acc).toMatchObject({
      grossAmount: '24000.00',
      discountAmount: '2400.00',
      netAmount: '21600.00',
      balanceAmount: '21600.00',
    });
    expect(acc.installments.map((i) => i.amountDue)).toEqual(['8000.00', '8000.00', '5600.00']);
    // plan inactive -> naye enrollments mein nahi chalega
    await http(app)
      .patch(`/api/v1/fee-plans/${other}`)
      .set(auth(saA))
      .send({ isActive: false })
      .expect(200);
  });

  // --------------------------------------------------------------- discounts
  it('discount limit: BA within limit approved, beyond -> 422 or pending; SA approves/rejects', async () => {
    const pct = (value: number, extra: Record<string, unknown> = {}) =>
      http(app)
        .post(`/api/v1/fee-accounts/${accountId}/discounts`)
        .set(auth(baA))
        .send({ kind: 'percent', value, reason: 'Merit', ...extra });

    const first = await pct(10).expect(201);
    expect(first.body.data.discount).toMatchObject({ status: 'approved', amount: '2400.00' });
    expect(first.body.data.account.balanceAmount).toBe('21600.00');

    // 10% + 15% = 25% > 20%
    const over = await pct(15).expect(422);
    expect(over.body.error.code).toBe('DISCOUNT_LIMIT_EXCEEDED');
    const pend = await pct(15, { requestApproval: true }).expect(201);
    expect(pend.body.data.discount.status).toBe('pending');
    expect(pend.body.data.account.balanceAmount).toBe('21600.00');
    const second = await pct(12, { requestApproval: true }).expect(409);
    expect(second.body.error.code).toBe('DISCOUNT_PENDING');

    const pendingList = await http(app)
      .get('/api/v1/discounts?status=pending')
      .set(auth(saA))
      .expect(200);
    expect(pendingList.body.data.map((d: { id: string }) => d.id)).toContain(
      pend.body.data.discount.id,
    );
    await http(app)
      .post(`/api/v1/discounts/${pend.body.data.discount.id}/approve`)
      .set(auth(baA))
      .expect(403);
    await http(app)
      .post(`/api/v1/discounts/${pend.body.data.discount.id}/approve`)
      .set(auth(saB))
      .expect(404);
    const approved = await http(app)
      .post(`/api/v1/discounts/${pend.body.data.discount.id}/approve`)
      .set(auth(saA))
      .expect(200);
    expect(approved.body.data).toMatchObject({
      discountAmount: '6000.00',
      netAmount: '18000.00',
      balanceAmount: '18000.00',
    });
    // 6000 aakhri EMI se: 8000 -> 2000
    expect(approved.body.data.installments.map((i: Inst) => i.amountDue)).toEqual([
      '8000.00',
      '8000.00',
      '2000.00',
    ]);
    const again = await http(app)
      .post(`/api/v1/discounts/${pend.body.data.discount.id}/approve`)
      .set(auth(saA))
      .expect(422);
    expect(again.body.error.code).toBe('DISCOUNT_ALREADY_DECIDED');

    // reject flow
    const p2 = await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(baA))
      .send({ kind: 'flat', value: 500, reason: 'Festival', requestApproval: true })
      .expect(201);
    await http(app)
      .post(`/api/v1/discounts/${p2.body.data.discount.id}/reject`)
      .set(auth(saA))
      .send({})
      .expect(400);
    const rej = await http(app)
      .post(`/api/v1/discounts/${p2.body.data.discount.id}/reject`)
      .set(auth(saA))
      .send({ reason: 'Not eligible' })
      .expect(200);
    expect(rej.body.data.balanceAmount).toBe('18000.00');

    // balance se zyada / 100% se zyada kabhi nahi
    const big = await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(saA))
      .send({ kind: 'flat', value: 18000.01, reason: 'Too big' })
      .expect(422);
    expect(big.body.error.code).toBe('DISCOUNT_EXCEEDS_BALANCE');
    await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(saA))
      .send({ kind: 'percent', value: 101, reason: 'Nope' })
      .expect(422);
    // SA: limit nahi, 2000 flat -> aakhri EMI waived
    const sa = await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(saA))
      .send({ kind: 'flat', value: 2000, reason: 'Scholarship' })
      .expect(201);
    expect(sa.body.data.account.balanceAmount).toBe('16000.00');
    expect(sa.body.data.account.installments[2]).toMatchObject({
      amountDue: '0.00',
      status: 'waived',
    });
    // other branch BA / trainer cannot touch it
    await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(baAB))
      .send({ kind: 'flat', value: 1, reason: 'Other branch' })
      .expect(404);
    await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(trA))
      .send({ kind: 'flat', value: 1, reason: 'Trainer' })
      .expect(403);
  });

  it('concurrent over-limit requests leave exactly one pending discount', async () => {
    const s = await student(baA, A.branchA);
    const e = await enroll(baA, { studentId: s.student.id, batchId, feePlanId: planId }).expect(
      201,
    );
    const id = e.body.data.feeAccount.id as string;
    const results = await Promise.all(
      [1, 2, 3].map(() =>
        http(app)
          .post(`/api/v1/fee-accounts/${id}/discounts`)
          .set(auth(baA))
          .send({ kind: 'percent', value: 50, reason: 'Race', requestApproval: true }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await prisma.discount.count({ where: { feeAccountId: id, status: 'pending' } })).toBe(1);
  });

  // ------------------------------------------------- old enrollment + reschedule
  it('old enrollment gets a fee plan later; past dates show overdue; reschedule forward only', async () => {
    const s = await student(baA, A.branchA);
    const e = await enroll(baA, { studentId: s.student.id, batchId }).expect(201);
    expect(e.body.data.feeAccount).toBeNull();
    const attach = await http(app)
      .post(`/api/v1/enrollments/${e.body.data.id}/fee-account`)
      .set(auth(baA))
      .send({ feePlanId: planId, scheduleFrom: ymdPlus(-40) })
      .expect(201);
    const accId = attach.body.data.feeAccount.id as string;
    await http(app)
      .post(`/api/v1/enrollments/${e.body.data.id}/fee-account`)
      .set(auth(baA))
      .send({ feePlanId: planId })
      .expect(409);
    await http(app)
      .post(`/api/v1/enrollments/${e.body.data.id}/fee-account`)
      .set(auth(trA))
      .send({ feePlanId: planId })
      .expect(403);

    let acc = await account(baA, accId);
    expect(acc.installments.map((i) => i.status)).toEqual(['overdue', 'overdue', 'pending']);
    expect(acc.overdueCount).toBe(2);

    const overdue = await http(app)
      .get(`/api/v1/fee-accounts?overdue=true&batchId=${batchId}`)
      .set(auth(baA))
      .expect(200);
    expect(overdue.body.data.map((a: { id: string }) => a.id)).toEqual([accId]);
    expect(overdue.body.data[0]).toMatchObject({
      nextDue: { seq: 1, dueDate: ymdPlus(-40), amountDue: '8000.00' },
      overdueCount: 2,
    });

    const dues = await http(app).get('/api/v1/fees/dues?window=overdue').set(auth(baA)).expect(200);
    expect(dues.body.meta.total).toBe(2);
    expect(dues.body.data[0]).toMatchObject({ seq: 1, daysOverdue: 40, remaining: '8000.00' });
    expect(dues.body.data[0].student.phone).toBeTruthy();
    const otherBranch = await http(app)
      .get('/api/v1/fees/dues?window=overdue')
      .set(auth(baAB))
      .expect(200);
    expect(otherBranch.body.meta.total).toBe(0);

    const inst2 = acc.installments[1];
    const back = await http(app)
      .patch(`/api/v1/fee-installments/${inst2.id}`)
      .set(auth(baA))
      .send({ dueDate: ymdPlus(-20), reason: 'Backward' })
      .expect(422);
    expect(back.body.error.code).toBe('RESCHEDULE_BACKWARD');
    await http(app)
      .patch(`/api/v1/fee-installments/${inst2.id}`)
      .set(auth(baA))
      .send({ dueDate: ymdPlus(5) })
      .expect(400);
    await http(app)
      .patch(`/api/v1/fee-installments/${inst2.id}`)
      .set(auth(baAB))
      .send({ dueDate: ymdPlus(5), reason: 'Other branch' })
      .expect(404);
    await http(app)
      .patch(`/api/v1/fee-installments/${inst2.id}`)
      .set(auth(baA))
      .send({ dueDate: ymdPlus(5), reason: 'Parent asked for time' })
      .expect(200);
    acc = await account(baA, accId);
    expect(acc.installments[1]).toMatchObject({ dueDate: ymdPlus(5), status: 'pending' });
    const log = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'fee_installment.rescheduled', entityId: inst2.id },
    });
    expect(log.afterValue).toMatchObject({ reason: 'Parent asked for time' });

    const week = await http(app).get('/api/v1/fees/dues?window=week').set(auth(baA)).expect(200);
    expect(week.body.data.map((d: { id: string }) => d.id)).toContain(inst2.id);

    const sum = await http(app).get('/api/v1/fees/summary').set(auth(baA)).expect(200);
    expect(sum.body.data).toMatchObject({
      currency: 'INR',
      overdue: { installments: 1, amount: '8000.00' },
      collectedThisMonth: '0.00',
    });
  });

  // ------------------------------------------------------------- visibility
  it('student sees only own fees; other tenants and other branches get 404', async () => {
    const stTok = await login(app, A, {
      id: stu.student.id,
      email: stuEmail,
      password: stu.temporaryPassword,
    });
    const mine = await http(app).get('/api/v1/me/fees').set(auth(stTok)).expect(200);
    expect(mine.body.data.accounts.map((a: { id: string }) => a.id)).toEqual([accountId]);
    expect(mine.body.data.totalBalance).toBe('16000.00');
    await http(app).get(`/api/v1/fee-accounts/${accountId}`).set(auth(stTok)).expect(200);
    const list = await http(app).get('/api/v1/fee-accounts').set(auth(stTok)).expect(200);
    expect(list.body.meta.total).toBe(1);
    const others = await prisma.studentFeeAccount.findFirstOrThrow({
      where: { instituteId: A.instituteId, id: { not: accountId } },
    });
    await http(app).get(`/api/v1/fee-accounts/${others.id}`).set(auth(stTok)).expect(404);
    await http(app)
      .post(`/api/v1/fee-accounts/${accountId}/discounts`)
      .set(auth(stTok))
      .send({ kind: 'flat', value: 1, reason: 'Self' })
      .expect(403);
    await http(app).get('/api/v1/fee-plans').set(auth(stTok)).expect(403);

    const sf = await http(app)
      .get(`/api/v1/students/${stu.student.id}/fees`)
      .set(auth(baA))
      .expect(200);
    expect(sf.body.data).toHaveLength(1);
    await http(app).get(`/api/v1/students/${stu.student.id}/fees`).set(auth(saB)).expect(404);
    await http(app).get(`/api/v1/fee-accounts/${accountId}`).set(auth(saB)).expect(404);
    await http(app).get(`/api/v1/fee-accounts/${accountId}`).set(auth(baAB)).expect(404);
    await http(app).get(`/api/v1/fee-accounts?branchId=${A.branchA}`).set(auth(baAB)).expect(403);
    await http(app).get('/api/v1/fee-accounts').set(auth(trA)).expect(403);
    void batchBranchB;
  });

  it('dropping an enrollment shows the pending fees from the account', async () => {
    const acc = await prisma.studentFeeAccount.findUniqueOrThrow({ where: { id: accountId } });
    const res = await http(app)
      .patch(`/api/v1/enrollments/${acc.enrollmentId}/status`)
      .set(auth(baA))
      .send({ status: 'dropped', reason: 'Left' })
      .expect(200);
    expect(res.body.data.pendingFees).toBe('16000.00');
  });

  it('database refuses a fee account whose numbers do not add up', async () => {
    await expect(
      prisma.studentFeeAccount.update({
        where: { id: accountId },
        data: { balanceAmount: '-1.00' },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.studentFeeAccount.update({
        where: { id: accountId },
        data: { netAmount: '99999.00' },
      }),
    ).rejects.toThrow();
  });
});
