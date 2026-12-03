import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const today = () => new Date().toISOString().slice(0, 10);

describe('Student permanent delete / purge (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let saA: Tokens, baA: Tokens, baAB: Tokens, trA: Tokens;
  let batchId: string, planId: string;

  const newStudent = async (t: Tokens) => {
    const email = `pg-${rnd()}@a.test`;
    const s = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(t))
        .send({
          branchId: A.branchA,
          fullName: 'Purge Me',
          email,
          phone: `+9197${String(rnd()).padStart(8, '0')}`,
        })
        .expect(201)
    ).body.data as { student: { id: string }; temporaryPassword: string };
    const e = await http(app)
      .post('/api/v1/enrollments')
      .set(auth(t))
      .send({ studentId: s.student.id, batchId, feePlanId: planId })
      .expect(201);
    const code = (
      await prisma.studentProfile.findUniqueOrThrow({ where: { userId: s.student.id } })
    ).studentCode;
    const tokens = await login(app, A, { email, password: s.temporaryPassword } as never);
    return {
      id: s.student.id,
      code,
      email,
      password: s.temporaryPassword,
      accountId: e.body.data.feeAccount.id as string,
      tokens,
    };
  };
  const purge = (t: Tokens, id: string, confirmCode: string) =>
    http(app).post(`/api/v1/students/${id}/purge`).set(auth(t)).send({ confirmCode });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'pga');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baAB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    trA = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));

    const courseId = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(saA))
        .send({ code: `PG${rnd()}`, title: 'Purge course', baseFee: 9000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    planId = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(saA))
        .send({
          courseId,
          name: 'Two EMI',
          totalAmount: 9000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 4500 },
            { seq: 2, dueAfterDays: 30, amount: 4500 },
          ],
        })
        .expect(201)
    ).body.data.id as string;
    batchId = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(saA))
        .send({
          branchId: A.branchA,
          code: `PG${rnd()}`.slice(0, 8),
          name: 'Purge batch',
          startDate: today(),
          courseIds: [courseId],
        })
        .expect(201)
    ).body.data.id as string;
  });

  afterAll(async () => {
    await app.close();
  });

  it('only SA / own-branch BA; trainer and other-branch BA refused; confirm code required', async () => {
    const s = await newStudent(baA);
    await purge(trA, s.id, s.code).expect(403);
    await purge(baAB, s.id, s.code).expect(403);
    const bad = await purge(baA, s.id, 'WRONG').expect(422);
    expect(bad.body.error.code).toBe('CONFIRM_MISMATCH');
    expect(await prisma.studentProfile.count({ where: { userId: s.id } })).toBe(1);
  });

  it('no payment history: BA removes the whole record, login stops working', async () => {
    const s = await newStudent(baA);
    const res = await purge(baA, s.id, s.code.toLowerCase()).expect(201);
    expect(res.body.data).toEqual({ mode: 'full', studentCode: s.code });

    expect(await prisma.user.count({ where: { id: s.id } })).toBe(0);
    expect(await prisma.studentProfile.count({ where: { userId: s.id } })).toBe(0);
    expect(await prisma.studentEnrollment.count({ where: { studentId: s.id } })).toBe(0);
    expect(await prisma.studentFeeAccount.count({ where: { id: s.accountId } })).toBe(0);
    expect(await prisma.authSession.count({ where: { userId: s.id } })).toBe(0);
    await http(app).get('/api/v1/auth/me').set(auth(s.tokens)).expect(401);
    expect(
      await prisma.auditLog.count({ where: { action: 'student.purged', entityId: s.id } }),
    ).toBe(1);
    await purge(baA, s.id, s.code).expect(404);
  });

  it('with payments: personal data wiped, payments and receipts kept for accounts', async () => {
    const s = await newStudent(saA);
    await http(app)
      .post('/api/v1/payments')
      .set(auth(saA))
      .set('Idempotency-Key', `pg-${rnd()}`)
      .send({ feeAccountId: s.accountId, amount: 4500, mode: 'cash' })
      .expect(201);

    const res = await purge(saA, s.id, s.code).expect(201);
    expect(res.body.data.mode).toBe('anonymized');

    const p = await prisma.studentProfile.findUniqueOrThrow({ where: { userId: s.id } });
    expect(p).toMatchObject({ fullName: 'Deleted student', address: null, dob: null });
    expect(p.deletedAt).not.toBeNull();
    const u = await prisma.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(u).toMatchObject({ email: null, phone: null, status: 'blocked' });
    expect(await prisma.payment.count({ where: { studentId: s.id } })).toBe(1);
    expect(await prisma.studentFeeAccount.count({ where: { id: s.accountId } })).toBe(1);
    expect(await prisma.authSession.count({ where: { userId: s.id } })).toBe(0);
    expect(
      (await prisma.studentEnrollment.findMany({ where: { studentId: s.id } })).map(
        (e) => e.status,
      ),
    ).toEqual(['dropped']);

    // Purana password + email ab kaam nahi karta, list mein nahi dikhta
    const r = await http(app)
      .post('/api/v1/auth/login')
      .send({ instituteSlug: A.slug, identifier: s.email, password: s.password });
    expect(r.status).toBeGreaterThanOrEqual(400);
    const list = await http(app).get('/api/v1/students?pageSize=100').set(auth(saA)).expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(s.id);

    const again = await purge(saA, s.id, s.code).expect(409);
    expect(again.body.error.code).toBe('STUDENT_ALREADY_PURGED');
  });

  it('an already soft-deleted student can still be purged', async () => {
    const s = await newStudent(saA);
    await prisma.studentFeeAccount.update({
      where: { id: s.accountId },
      data: { status: 'cancelled' },
    });
    await http(app).delete(`/api/v1/students/${s.id}`).set(auth(saA)).expect(204);
    const res = await purge(saA, s.id, s.code).expect(201);
    expect(res.body.data.mode).toBe('full');
    expect(await prisma.user.count({ where: { id: s.id } })).toBe(0);
  });
});
