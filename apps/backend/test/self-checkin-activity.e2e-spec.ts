import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) => new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);
const PASSWORD = 'Student-pass-2026';
// Branch A: Laxmi Nagar. ~15 m inside, ~1.1 km outside.
const BRANCH = { lat: 28.6304, lng: 77.2773 };
const NEAR = { lat: 28.6305, lng: 77.2774 };
const FAR = { lat: 28.6404, lng: 77.2773 };

describe('Student self check-in at branch + Super Admin activity export (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, ba: Tokens, tr: Tokens, st: Tokens;
  let batch: string, stId: string, other: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'sci');
    const s = await createUser(prisma, A, 'super_admin');
    const b = await createUser(prisma, A, 'branch_admin', A.branchA);
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    for (const [u, type] of [
      [b, 'branch_admin'],
      [t, 'trainer'],
    ] as const) {
      await prisma.staffProfile.create({
        data: { userId: u.id, instituteId: A.instituteId, staffType: type, fullName: `Staff ${type}`, employeeCode: `E${rnd()}` },
      });
    }
    [sa, ba, tr] = await Promise.all([s, b, t].map((u) => login(app, A, u)));

    const course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `SC${rnd()}`, title: 'Web Basics', baseFee: 5000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    // No schedule = class every day, check-in open all day, never late
    batch = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(sa))
        .send({ branchId: A.branchA, code: `SC${rnd()}`.slice(0, 8), name: 'Self Check-in Batch', startDate: day(-3), courseIds: [course] })
        .expect(201)
    ).body.data.id as string;
    await http(app).patch(`/api/v1/batches/${batch}`).set(auth(sa)).send({ status: 'running' }).expect(200);
    await http(app).post(`/api/v1/batches/${batch}/trainers`).set(auth(sa)).send({ trainerId: t.id }).expect(201);

    const email = `st-${rnd()}@sci.test`;
    stId = (
      await http(app)
        .post('/api/v1/auth/register')
        .send({
          instituteSlug: A.slug,
          email,
          password: PASSWORD,
          phone: `+9197${String(rnd()).padStart(8, '0')}`,
          fullName: 'App Student',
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
    await http(app).post('/api/v1/enrollments').set(auth(sa)).send({ studentId: stId, batchId: batch }).expect(201);
    // second student: online class, no check-in
    other = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(sa))
        .send({ branchId: A.branchA, fullName: 'Online Student', phone: `+9196${String(rnd()).padStart(8, '0')}`, address: 'x' })
        .expect(201)
    ).body.data.student.id as string;
    await http(app).post('/api/v1/enrollments').set(auth(sa)).send({ studentId: other, batchId: batch }).expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  const checkIn = (pos: { lat: number; lng: number }, extra: Record<string, unknown> = {}) =>
    http(app)
      .post('/api/v1/me/attendance/check-in')
      .set(auth(st))
      .send({ batchId: batch, ...pos, accuracyM: 12, ...extra });

  it('no branch location -> no self check-in (trainer marks)', async () => {
    const t = (await http(app).get('/api/v1/me/attendance/today').set(auth(st)).expect(200)).body.data;
    expect(t.classes).toHaveLength(1);
    expect(t.classes[0]).toMatchObject({ branchLocationSet: false, window: 'open', record: null });
    expect((await checkIn(NEAR).expect(422)).body.error.code).toBe('BRANCH_LOCATION_UNSET');
  });

  it('outside the branch area is refused; inside marks present once', async () => {
    await prisma.branch.update({
      where: { id: A.branchA },
      data: { latitude: BRANCH.lat.toFixed(6), longitude: BRANCH.lng.toFixed(6), geofenceRadiusM: 200 },
    });
    expect((await checkIn(FAR).expect(422)).body.error.code).toBe('OUTSIDE_BRANCH');
    expect((await checkIn(NEAR, { accuracyM: 900 }).expect(422)).body.error.code).toBe('POOR_LOCATION');
    expect(
      (await checkIn(NEAR, { clientTime: new Date(Date.now() - 3_600_000).toISOString() }).expect(422)).body.error
        .code,
    ).toBe('TIME_DRIFT');

    const ok = (await checkIn(NEAR).expect(201)).body.data;
    expect(ok.status).toBe('present');
    expect(ok.distanceM).toBeLessThan(200);
    expect((await checkIn(NEAR).expect(409)).body.error.code).toBe('ALREADY_MARKED');

    const t = (await http(app).get('/api/v1/me/attendance/today').set(auth(st)).expect(200)).body.data;
    expect(t.classes[0]).toMatchObject({ canCheckIn: false, record: { status: 'present', source: 'self_checkin' } });

    // another student's batch cannot be used
    const r = await http(app)
      .post('/api/v1/me/attendance/check-in')
      .set(auth(st))
      .send({ batchId: '00000000-0000-7000-8000-000000000000', ...NEAR })
      .expect(422);
    expect(r.body.error.code).toBe('NO_CLASS_TODAY');
  });

  it('trainer still sees the class as pending and marks the rest (online class)', async () => {
    const sum = (await http(app).get('/api/v1/me/trainer/summary').set(auth(tr)).expect(200)).body.data;
    const b = sum.batches.find((x: { id: string }) => x.id === batch);
    expect(b.today.session.marked).toBe(false);
    expect(b.today.session.selfCheckIns).toEqual([{ studentId: stId, status: 'present' }]);

    // trainer sends everyone; the self check-in is kept as it is
    const s = (
      await http(app)
        .post('/api/v1/attendance/sessions')
        .set(auth(tr))
        .send({
          batchId: batch,
          records: [
            { studentId: stId, status: 'absent' },
            { studentId: other, status: 'present' },
          ],
        })
        .expect(201)
    ).body.data;
    const rec = (id: string) => s.records.find((r: { studentId: string }) => r.studentId === id);
    expect(rec(stId)).toMatchObject({ status: 'present', source: 'self_checkin' });
    expect(rec(other)).toMatchObject({ status: 'present', source: 'trainer' });
    expect(s.summary.total).toBe(2);

    // second submit -> already marked (correction route)
    const again = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batch, records: [{ studentId: other, status: 'absent' }] })
      .expect(409);
    expect(again.body.error.code).toBe('SESSION_EXISTS');
    const sum2 = (await http(app).get('/api/v1/me/trainer/summary').set(auth(tr)).expect(200)).body.data;
    expect(sum2.batches.find((x: { id: string }) => x.id === batch).today.session.marked).toBe(true);
  });

  it('activity export: Super Admin only, any branch, any past period', async () => {
    expect((await http(app).get('/api/v1/audit-logs/export').set(auth(ba)).expect(403)).body.error).toBeDefined();
    await http(app).get('/api/v1/audit-logs/export').set(auth(tr)).expect(403);

    const all = (
      await http(app).get(`/api/v1/audit-logs/export?branchId=${A.branchA}&from=${day(-180)}&to=${day(0)}`).set(auth(sa)).expect(200)
    ).body;
    expect(all.meta.total).toBe(all.data.length);
    const actions = all.data.map((r: { action: string }) => r.action);
    expect(actions).toContain('attendance.self_check_in');
    expect(actions).toContain('attendance.marked');
    expect(all.data.every((r: { branch: { id: string } | null }) => r.branch?.id === A.branchA)).toBe(true);

    // who did it: only the trainer's entries
    const trId = (await prisma.attendanceSession.findFirstOrThrow({ where: { batchId: batch } })).takenById;
    const byTrainer = (await http(app).get(`/api/v1/audit-logs/export?actorUserId=${trId}`).set(auth(sa)).expect(200))
      .body.data;
    expect(byTrainer.length).toBeGreaterThan(0);
    expect(byTrainer.every((r: { actor: { id: string } }) => r.actor.id === trId)).toBe(true);

    // only deletions: remove the trainer from the batch, then filter
    const asg = await prisma.trainerAssignment.findFirstOrThrow({ where: { batchId: batch } });
    await http(app).delete(`/api/v1/batches/${batch}/trainers/${asg.id}`).set(auth(sa)).expect(204);
    const del = (await http(app).get(`/api/v1/audit-logs?deletions=true`).set(auth(sa)).expect(200)).body.data;
    expect(del.map((r: { action: string }) => r.action)).toEqual(['batch.trainer_removed']);

    // older than 180 days: works (nothing that old in a fresh test institute)
    const old = (await http(app).get(`/api/v1/audit-logs/export?to=${day(-181)}`).set(auth(sa)).expect(200)).body;
    expect(old.data).toEqual([]);

    // the export itself is in the audit log
    const logged = await prisma.auditLog.count({ where: { instituteId: A.instituteId, action: 'audit.exported' } });
    expect(logged).toBe(3);
  });

  it('branch admin draws a staff zone: trainer can check in / out only inside it', async () => {
    // Branch Admin: only own branch
    await http(app)
      .post('/api/v1/attendance-zones')
      .set(auth(ba))
      .send({ branchId: A.branchB, name: 'Other', latitude: BRANCH.lat, longitude: BRANCH.lng, radiusM: 50, appliesTo: 'staff' })
      .expect(403);
    await http(app)
      .post('/api/v1/attendance-zones')
      .set(auth(ba))
      .send({ branchId: A.branchA, name: 'Front gate', latitude: BRANCH.lat, longitude: BRANCH.lng, radiusM: 50, appliesTo: 'staff' })
      .expect(201);

    const punch = (path: 'check-in' | 'check-out', body: object) =>
      http(app).post(`/api/v1/attendance/me/${path}`).set(auth(tr)).send(body);

    expect((await punch('check-in', {}).expect(422)).body.error.code).toBe('LOCATION_REQUIRED');
    expect((await punch('check-in', FAR).expect(422)).body.error.code).toBe('OUTSIDE_ZONE');
    // GPS error (±120 m) bigger than a 50 m zone: cannot prove the trainer is inside
    expect((await punch('check-in', { ...NEAR, accuracyM: 120 }).expect(422)).body.error.code).toBe('POOR_LOCATION');
    expect((await punch('check-in', { ...NEAR, mocked: true }).expect(422)).body.error.code).toBe('MOCK_LOCATION');
    await punch('check-in', { ...NEAR, accuracyM: 12 }).expect(201);

    // check-out also only inside the zone (no "check out from home")
    expect((await punch('check-out', {}).expect(422)).body.error.code).toBe('LOCATION_REQUIRED');
    expect((await punch('check-out', FAR).expect(422)).body.error.code).toBe('OUTSIDE_ZONE');
    await punch('check-out', { ...NEAR, accuracyM: 12 }).expect(200);
  });
});
