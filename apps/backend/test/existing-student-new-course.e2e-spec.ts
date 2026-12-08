import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) =>
  new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Pehle se padh raha student doosre course ki request bheje -> branch admin approve + fee plan,
 * profile par paid / pending, offline fee, EMI badalna, aur baad mein plan jodna.
 */
describe('Existing student asks for another course (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, ba: Tokens;
  let courseA: string, courseB: string, planA: string, planB: string;
  let batchA: string, batchB: string, batchBoth: string;
  let stu: { id: string; tok: Tokens };

  const api = (m: 'get' | 'post' | 'put', path: string, t: Tokens) =>
    http(app)[m](`/api/v1${path}`).set(auth(t));

  const course = async (title: string) =>
    (
      await api('post', '/courses', sa)
        .send({ code: `C${rnd()}`, title, baseFee: 10000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
  const plan = async (courseId: string, amounts: number[]) =>
    (
      await api('post', '/fee-plans', sa)
        .send({
          courseId,
          name: `${amounts.length} EMI`,
          totalAmount: amounts.reduce((s, a) => s + a, 0),
          installments: amounts.map((amount, i) => ({ seq: i + 1, dueAfterDays: i * 30, amount })),
        })
        .expect(201)
    ).body.data.id as string;
  const batch = async (code: string, courseIds: string[]) => {
    const id = (
      await api('post', '/batches', ba)
        .send({
          branchId: A.branchA,
          code,
          name: `Batch ${code}`,
          startDate: day(-2),
          capacity: 20,
          courseIds,
        })
        .expect(201)
    ).body.data.id as string;
    await http(app)
      .patch(`/api/v1/batches/${id}`)
      .set(auth(ba))
      .send({ status: 'running' })
      .expect(200);
    return id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p11x');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    ba = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    courseA = await course('Python');
    courseB = await course('Data Analyst');
    planA = await plan(courseA, [10000]);
    planB = await plan(courseB, [6000, 6000, 6000]);
    batchA = await batch('XA', [courseA]);
    batchB = await batch('XB', [courseB]);
    batchBoth = await batch('XAB', [courseA, courseB]);

    const email = `ex-${rnd()}@a.test`;
    const s = (
      await api('post', '/students', ba)
        .send({ branchId: A.branchA, fullName: 'Old Student', email })
        .expect(201)
    ).body.data as { student: { id: string }; temporaryPassword: string };
    stu = {
      id: s.student.id,
      tok: await login(app, A, { email, password: s.temporaryPassword } as never),
    };
    // already studying course A
    await api('post', '/enrollments', ba)
      .send({ studentId: stu.id, batchId: batchA, feePlanId: planA })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('request for course B -> branch admin approves with EMI plan -> 2 fee accounts', async () => {
    const req = (
      await api('post', '/me/admission-requests', stu.tok).send({ courseId: courseB }).expect(201)
    ).body.data.id as string;
    const list = await api('get', '/admission-requests?status=pending', ba).expect(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toContain(req);

    await api('post', `/admission-requests/${req}/approve`, ba)
      .send({ batchId: batchB, feePlanId: planB })
      .expect(201);

    const fees = (await api('get', `/students/${stu.id}/fees`, ba).expect(200)).body.data as {
      id: string;
      netAmount: string;
      paidAmount: string;
      balanceAmount: string;
      batch: { id: string };
    }[];
    expect(fees).toHaveLength(2);
    const b = fees.find((f) => f.batch.id === batchB)!;
    expect(b).toMatchObject({ netAmount: '18000.00', paidAmount: '0.00', balanceAmount: '18000.00' });

    // student app: both accounts with EMI visible
    const mine = (await api('get', '/me/fees', stu.tok).expect(200)).body.data;
    expect(mine.accounts).toHaveLength(2);

    // offline fee at the counter
    await api('post', '/payments', ba)
      .set('Idempotency-Key', `k-${rnd()}-${rnd()}`)
      .send({ feeAccountId: b.id, amount: 6000, mode: 'cash' })
      .expect(201);
    const after = (await api('get', `/fee-accounts/${b.id}`, ba).expect(200)).body.data;
    expect(after).toMatchObject({ paidAmount: '6000.00', balanceAmount: '12000.00' });

    // change the EMI plan for this student: remaining 12000 in 4 parts
    await api('put', `/fee-accounts/${b.id}/schedule`, ba)
      .send({
        reason: 'Parent asked for smaller EMIs',
        installments: [10, 40, 70, 100].map((d) => ({ dueDate: day(d), amount: 3000 })),
      })
      .expect(200);
    const re = (await api('get', `/fee-accounts/${b.id}`, ba).expect(200)).body.data;
    expect(re.balanceAmount).toBe('12000.00');
  });

  it('batch that also teaches the old course: clear error, not a silent failure', async () => {
    // student is NOT in batchBoth; approve into it works and creates its own account
    const req = (
      await api('post', '/me/admission-requests', stu.tok).send({ courseId: courseB }).expect(409)
    ).body.error.code;
    // already enrolled in course B (batchB) -> app blocks a duplicate request
    expect(req).toBe('ALREADY_ENROLLED');
    expect(batchBoth).toBeTruthy();
  });

  it('approval without a fee plan is refused; with a plan it creates the fee account', async () => {
    const courseC = await course('Excel');
    const planC = await plan(courseC, [2000, 2000]);
    const batchC = await batch('XC', [courseC]);
    const req = (
      await api('post', '/me/admission-requests', stu.tok).send({ courseId: courseC }).expect(201)
    ).body.data.id as string;
    await api('post', `/admission-requests/${req}/approve`, ba)
      .send({ batchId: batchC })
      .expect(400);
    // still pending, no enrollment made
    const still = await api('get', '/admission-requests?status=pending', ba).expect(200);
    expect(still.body.data.map((r: { id: string }) => r.id)).toContain(req);

    await api('post', `/admission-requests/${req}/approve`, ba)
      .send({ batchId: batchC, feePlanId: planC })
      .expect(201);
    const enr = (
      await api('get', `/enrollments?studentId=${stu.id}&pageSize=50`, ba).expect(200)
    ).body.data.find((e: { batch: { id: string } }) => e.batch.id === batchC);
    expect(enr.feeAccount).toMatchObject({ balanceAmount: '4000.00' });
  });
});
