import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) =>
  new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);
const ALL_DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const PASSWORD = 'Student-pass-2026';

/** Trainer marks attendance in the trainer app -> the student sees it in the student app */
describe('Trainer marks attendance, student app shows it (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, tr: Tokens, st: Tokens;
  let stId: string, course: string, trainerId: string;

  const makeBatch = async (schedule?: Record<string, unknown>) => {
    const id = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(sa))
        .send({
          branchId: A.branchA,
          code: `TM${rnd()}`.slice(0, 8),
          name: 'Marked Batch',
          startDate: day(-3),
          courseIds: [course],
          ...(schedule ? { schedule } : {}),
        })
        .expect(201)
    ).body.data.id as string;
    await http(app).patch(`/api/v1/batches/${id}`).set(auth(sa)).send({ status: 'running' }).expect(200);
    await http(app)
      .post(`/api/v1/batches/${id}/trainers`)
      .set(auth(sa))
      .send({ trainerId })
      .expect(201);
    await http(app)
      .post('/api/v1/enrollments')
      .set(auth(sa))
      .send({ studentId: stId, batchId: id })
      .expect(201);
    return id;
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'tms');
    const s = await createUser(prisma, A, 'super_admin');
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    trainerId = t.id;
    await prisma.staffProfile.create({
      data: {
        userId: t.id,
        instituteId: A.instituteId,
        staffType: 'trainer',
        fullName: 'Trainer T',
        employeeCode: `E${rnd()}`,
      },
    });
    [sa, tr] = await Promise.all([s, t].map((u) => login(app, A, u)));
    course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `TM${rnd()}`, title: 'Marking', baseFee: 5000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const email = `tm-${rnd()}@tms.test`;
    stId = (
      await http(app)
        .post('/api/v1/auth/register')
        .send({
          instituteSlug: A.slug,
          email,
          password: PASSWORD,
          phone: `+9195${String(rnd()).padStart(8, '0')}`,
          fullName: 'Marked Student',
          branchId: A.branchA,
        })
        .expect(201)
    ).body.data.userId as string;
    st = (
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: PASSWORD, loginAs: 'student' })
        .expect(200)
    ).body.data as Tokens;
  });

  afterAll(async () => {
    await app.close();
  });

  const markAndCheck = async (batchId: string) => {
    // trainer app: today's batches -> mark
    const r = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId, records: [{ studentId: stId, status: 'present' }] });
    expect(r.status).toBe(201);

    // student app: month view + today card both show it
    const month = await http(app)
      .get('/api/v1/me/attendance')
      .query({ from: day(-1), to: day(0) })
      .set(auth(st))
      .expect(200);
    expect(JSON.stringify(month.body.data)).toContain('present');
    const today = await http(app).get('/api/v1/me/attendance/today').set(auth(st)).expect(200);
    const c = today.body.data.classes.find((x: { batch: { id: string } }) => x.batch.id === batchId);
    expect(c?.record?.status).toBe('present');
  };

  it('batch with a timetable (class today)', async () => {
    await markAndCheck(await makeBatch({ days: ALL_DAYS, start: '00:00', end: '23:59' }));
  });

  it('batch without timetable days = class every day (trainer can still mark)', async () => {
    await markAndCheck(await makeBatch());
  });
});
