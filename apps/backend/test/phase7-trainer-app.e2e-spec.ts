import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type TestUser, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) => new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);
// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('Phase 7 trainer app APIs (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, ba: Tokens, tr: Tokens, tr2: Tokens, stud: Tokens;
  let trU: TestUser, stU: TestUser, baU: TestUser;
  let batchA: string, batchB: string;
  let sA1: string, sA2: string, sB1: string;

  const loginWith = (u: TestUser, loginAs?: string) =>
    http(app).post('/api/v1/auth/login').send({ instituteSlug: A.slug, identifier: u.email, password: u.password, loginAs });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p7');
    const s = await createUser(prisma, A, 'super_admin');
    baU = await createUser(prisma, A, 'branch_admin', A.branchA);
    trU = await createUser(prisma, A, 'trainer', A.branchA);
    const tr2U = await createUser(prisma, A, 'trainer', A.branchB);
    stU = await createUser(prisma, A, 'student', A.branchA);
    for (const [u, type] of [
      [baU, 'branch_admin'],
      [trU, 'trainer'],
      [tr2U, 'trainer'],
    ] as const) {
      await prisma.staffProfile.create({
        data: {
          userId: u.id,
          instituteId: A.instituteId,
          staffType: type,
          fullName: `Staff ${type} ${rnd()}`,
          employeeCode: `E${rnd()}`,
          monthlySalary: 25000,
        },
      });
    }
    [sa, ba, tr, tr2, stud] = await Promise.all([s, baU, trU, tr2U, stU].map((u) => login(app, A, u)));

    const course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `P7${rnd()}`, title: 'Python Basics', baseFee: 9000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const batch = async (branchId: string, code: string) => {
      const id = (
        await http(app)
          .post('/api/v1/batches')
          .set(auth(sa))
          .send({
            branchId,
            code,
            name: `Batch ${code}`,
            startDate: day(-3),
            capacity: 10,
            schedule: { days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'], start: '07:00', end: '09:00' },
            courseIds: [course],
          })
          .expect(201)
      ).body.data.id as string;
      await http(app).patch(`/api/v1/batches/${id}`).set(auth(sa)).send({ status: 'running' }).expect(200);
      return id;
    };
    batchA = await batch(A.branchA, `A${rnd()}`.slice(0, 8));
    batchB = await batch(A.branchB, `B${rnd()}`.slice(0, 8));
    await http(app).post(`/api/v1/batches/${batchA}/trainers`).set(auth(sa)).send({ trainerId: trU.id }).expect(201);
    await http(app).post(`/api/v1/batches/${batchB}/trainers`).set(auth(sa)).send({ trainerId: tr2U.id }).expect(201);

    const student = async (branchId: string, batchId: string, name: string) => {
      const id = (
        await http(app)
          .post('/api/v1/students')
          .set(auth(sa))
          .send({ branchId, fullName: name, phone: `+9198${String(rnd()).padStart(8, '0')}`, address: 'Secret street 1' })
          .expect(201)
      ).body.data.student.id as string;
      await http(app).post('/api/v1/enrollments').set(auth(sa)).send({ studentId: id, batchId }).expect(201);
      return id;
    };
    sA1 = await student(A.branchA, batchA, 'Riya Sharma');
    sA2 = await student(A.branchA, batchA, 'Kabir Khan');
    sB1 = await student(A.branchB, batchB, 'Other Branch Student');
  });

  afterAll(async () => {
    await app.close();
  });

  it('login type: trainer/student chosen on the login screen is enforced by the backend', async () => {
    await loginWith(trU, 'trainer').expect(200);
    await loginWith(stU, 'student').expect(200);

    const sessionsBefore = await prisma.authSession.count({ where: { userId: trU.id } });
    const wrong = await loginWith(trU, 'student').expect(403);
    expect(wrong.body.error.code).toBe('WRONG_ACCOUNT_TYPE');
    // no session / token is created for a rejected login type
    expect(await prisma.authSession.count({ where: { userId: trU.id } })).toBe(sessionsBefore);
    expect(wrong.body.data).toBeUndefined();

    expect((await loginWith(stU, 'trainer').expect(403)).body.error.code).toBe('WRONG_ACCOUNT_TYPE');
    expect((await loginWith(baU, 'trainer').expect(403)).body.error.code).toBe('WRONG_ACCOUNT_TYPE');
    // wrong password never reveals the account type
    await http(app)
      .post('/api/v1/auth/login')
      .send({ instituteSlug: A.slug, identifier: stU.email, password: 'Wrong-pass-2026', loginAs: 'trainer' })
      .expect(401);
    // admin web logs in without loginAs (unchanged)
    await loginWith(baU).expect(200);
    await loginWith(trU, 'admin').expect(400);
  });

  it('staff profile: own data only, no salary; photo must be own image', async () => {
    const p = (await http(app).get('/api/v1/me/staff-profile').set(auth(tr)).expect(200)).body.data;
    expect(p.id).toBe(trU.id);
    expect(p.employeeCode).toMatch(/^E\d+/);
    expect(p.batches.map((b: { id: string }) => b.id)).toEqual([batchA]);
    expect(p.branches.map((b: { id: string }) => b.id)).toEqual([A.branchA]);
    expect(p.courses[0].title).toBe('Python Basics');
    expect(p).not.toHaveProperty('monthlySalary');
    expect(JSON.stringify(p)).not.toContain('25000');

    // student has no staff profile
    await http(app).get('/api/v1/me/staff-profile').set(auth(stud)).expect(404);

    const own = (
      await http(app).post('/api/v1/files').set(auth(tr)).attach('file', PNG, { filename: 'me.png' }).expect(201)
    ).body.data.id as string;
    const upd = (
      await http(app).patch('/api/v1/me/staff-profile').set(auth(tr)).send({ photoFileId: own }).expect(200)
    ).body.data;
    expect(upd.photoFileId).toBe(own);
    // trainer can open own photo
    await http(app).get(`/api/v1/files/${own}/content`).set(auth(tr)).expect(200);

    // someone else's file -> 404, PDF -> 422
    const others = (
      await http(app).post('/api/v1/files').set(auth(tr2)).attach('file', PNG, { filename: 'x.png' }).expect(201)
    ).body.data.id as string;
    await http(app).patch('/api/v1/me/staff-profile').set(auth(tr)).send({ photoFileId: others }).expect(404);
    const pdf = (
      await http(app)
        .post('/api/v1/files')
        .set(auth(tr))
        .attach('file', Buffer.from('%PDF-1.4\n'), { filename: 'a.pdf' })
        .expect(201)
    ).body.data.id as string;
    await http(app).patch('/api/v1/me/staff-profile').set(auth(tr)).send({ photoFileId: pdf }).expect(422);
    await http(app).patch('/api/v1/me/staff-profile').set(auth(tr)).send({ photoFileId: null }).expect(200);
    // nothing else is self-editable
    await http(app)
      .patch('/api/v1/me/staff-profile')
      .set(auth(tr))
      .send({ photoFileId: null, fullName: 'Hacker', branchId: A.branchB })
      .expect(400);
  });

  it('dashboard summary: only assigned batches; pending attendance clears after marking', async () => {
    const s1 = (await http(app).get('/api/v1/me/trainer/summary').set(auth(tr)).expect(200)).body.data;
    expect(s1.date).toBe(day());
    expect(s1.totals).toMatchObject({ batches: 1, students: 2, todayClasses: 1, pendingAttendance: 1 });
    expect(s1.batches[0]).toMatchObject({ id: batchA, studentCount: 2 });
    expect(s1.batches[0].today).toMatchObject({ scheduled: true, holiday: null, session: null });

    await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({
        batchId: batchA,
        records: [
          { studentId: sA1, status: 'present' },
          { studentId: sA2, status: 'absent' },
        ],
      })
      .expect(201);
    // duplicate submission is rejected safely
    await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, records: [{ studentId: sA1, status: 'present' }] })
      .expect(409);

    const s2 = (await http(app).get('/api/v1/me/trainer/summary').set(auth(tr)).expect(200)).body.data;
    expect(s2.totals.pendingAttendance).toBe(0);
    expect(s2.totals.sessionsThisMonth).toBe(1);
    expect(s2.batches[0].today.session).toMatchObject({ present: 1, absent: 1, total: 2 });

    // students and branch admins do not get a trainer dashboard
    await http(app).get('/api/v1/me/trainer/summary').set(auth(stud)).expect(403);
    await http(app).get('/api/v1/me/trainer/summary').set(auth(ba)).expect(403);
  });

  it('branch isolation: trainer cannot reach another branch or unassigned batch', async () => {
    await http(app).get(`/api/v1/batches/${batchB}`).set(auth(tr)).expect(404);
    await http(app).get(`/api/v1/batches/${batchB}/students`).set(auth(tr)).expect(404);
    await http(app).get(`/api/v1/students/${sB1}`).set(auth(tr)).expect(404);
    await http(app).get(`/api/v1/attendance/students/${sB1}`).set(auth(tr)).expect(404);
    const list = (await http(app).get(`/api/v1/students?batchId=${batchB}`).set(auth(tr)).expect(200)).body;
    expect(list.data).toHaveLength(0);
    const mine = (await http(app).get('/api/v1/students').set(auth(tr)).expect(200)).body.data as { id: string }[];
    expect(mine.map((x) => x.id).sort()).toEqual([sA1, sA2].sort());

    // marking another branch's batch is refused
    const mark = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchB, records: [{ studentId: sB1, status: 'present' }] });
    expect([403, 404]).toContain(mark.status);

    // sessions list only shows assigned batches
    const sessions = (await http(app).get('/api/v1/attendance/sessions').set(auth(tr)).expect(200)).body.data as {
      batch: { id: string };
    }[];
    expect(sessions.every((x) => x.batch.id === batchA)).toBe(true);

    // finalized attendance cannot be edited by a trainer; past dates cannot be marked
    const sid = sessions[0] as unknown as { id: string };
    await http(app)
      .put(`/api/v1/attendance/sessions/${sid.id}/records/${sA2}`)
      .set(auth(tr))
      .send({ status: 'present', reason: 'Trainer wants to change' })
      .expect(403);
    const past = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, date: day(-1), records: [{ studentId: sA1, status: 'present' }] })
      .expect(422);
    expect(past.body.error.code).toBe('ONLY_TODAY');

    // admin areas are closed
    await http(app).get('/api/v1/staff').set(auth(tr)).expect(403);
    await http(app).post(`/api/v1/batches/${batchA}/trainers`).set(auth(tr)).send({ trainerId: trU.id }).expect(403);
    await http(app).patch(`/api/v1/batches/${batchA}`).set(auth(tr)).send({ name: 'Renamed' }).expect(403);
    await http(app).get('/api/v1/payments').set(auth(tr)).expect(403);
  });

  it('student detail for trainer hides private contact data', async () => {
    const s = (await http(app).get(`/api/v1/students/${sA1}`).set(auth(tr)).expect(200)).body.data;
    expect(s.fullName).toBe('Riya Sharma');
    expect(s.phone).toBeUndefined();
    expect(s.address).toBeUndefined();
    expect(JSON.stringify(s)).not.toContain('Secret street');
    const roster = (await http(app).get(`/api/v1/batches/${batchA}/students`).set(auth(tr)).expect(200)).body.data;
    expect(roster).toHaveLength(2);
    expect(roster[0].phone).toBeUndefined();
  });
});
