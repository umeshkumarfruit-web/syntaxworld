import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) =>
  new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);
const key = () => `adm-${rnd()}-${rnd()}`;

describe('Phase 5 Branch Admin: admissions, attendance, staff, holidays, announcements, expenses (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let sa: Tokens, ba: Tokens, tr: Tokens, tr2: Tokens, acc: Tokens, saB: Tokens;
  let baId: string, trId: string, tr2Id: string;
  let course: string, plan: string, batchA: string, batchB: string;
  let studentId: string;
  let sessionId: string;

  const staffProfile = (
    userId: string,
    type: 'branch_admin' | 'trainer' | 'accountant',
    name: string,
  ) =>
    prisma.staffProfile.create({
      data: {
        userId,
        instituteId: A.instituteId,
        staffType: type,
        fullName: name,
        employeeCode: `E${rnd()}`,
      },
    });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p5a');
    B = await createWorld(prisma, 'p5b');
    const s = await createUser(prisma, A, 'super_admin');
    const b = await createUser(prisma, A, 'branch_admin', A.branchA);
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    const t2 = await createUser(prisma, A, 'trainer', A.branchB);
    const a = await createUser(prisma, A, 'accountant', A.branchA);
    baId = b.id;
    trId = t.id;
    tr2Id = t2.id;
    await staffProfile(b.id, 'branch_admin', 'Branch Admin A');
    await staffProfile(t.id, 'trainer', 'Trainer A');
    await staffProfile(t2.id, 'trainer', 'Trainer B');
    await staffProfile(a.id, 'accountant', 'Accounts A');
    [sa, ba, tr, tr2, acc] = await Promise.all([s, b, t, t2, a].map((u) => login(app, A, u)));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `P5${rnd()}`, title: 'Phase5 Course', baseFee: 10000, status: 'published' })
        .expect(201)
    ).body.data.id;
    plan = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(sa))
        .send({
          courseId: course,
          name: '2 EMI',
          totalAmount: 10000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 5000 },
            { seq: 2, dueAfterDays: 30, amount: 5000 },
          ],
        })
        .expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('batches: BA creates in own branch only; BA can create courses (not delete); trainer assignment validated', async () => {
    const body = (branchId: string, code: string) => ({
      branchId,
      code,
      name: `Batch ${code}`,
      startDate: day(-3),
      capacity: 20,
      schedule: {
        days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
        start: '07:00',
        end: '09:00',
      },
      courseIds: [course],
    });
    batchA = (
      await http(app).post('/api/v1/batches').set(auth(ba)).send(body(A.branchA, 'P5A')).expect(201)
    ).body.data.id;
    await http(app).post('/api/v1/batches').set(auth(ba)).send(body(A.branchB, 'P5B')).expect(403);
    batchB = (
      await http(app).post('/api/v1/batches').set(auth(sa)).send(body(A.branchB, 'P5B')).expect(201)
    ).body.data.id;
    await http(app)
      .patch(`/api/v1/batches/${batchA}`)
      .set(auth(ba))
      .send({ status: 'running' })
      .expect(200);
    await http(app)
      .patch(`/api/v1/batches/${batchB}`)
      .set(auth(ba))
      .send({ status: 'running' })
      .expect(404);
    await http(app)
      .patch(`/api/v1/batches/${batchB}`)
      .set(auth(sa))
      .send({ status: 'running' })
      .expect(200);
    // Branch Admin course bana sakta hai (owner decision 2026-11-23); delete sirf SA
    const baCourse = await http(app)
      .post('/api/v1/courses')
      .set(auth(ba))
      .send({ code: `X${rnd()}`, title: 'By BA', baseFee: 1 })
      .expect(201);
    await http(app).delete(`/api/v1/courses/${baCourse.body.data.id}`).set(auth(ba)).expect(403);
    // Trainer B (branch B) ko branch A ke batch mein nahi
    const bad = await http(app)
      .post(`/api/v1/batches/${batchA}/trainers`)
      .set(auth(ba))
      .send({ trainerId: tr2Id })
      .expect(422);
    expect(bad.body.error.code).toBe('TRAINER_NOT_IN_BRANCH');
    await http(app)
      .post(`/api/v1/batches/${batchA}/trainers`)
      .set(auth(ba))
      .send({ trainerId: trId })
      .expect(201);
    await http(app)
      .post(`/api/v1/batches/${batchB}/trainers`)
      .set(auth(sa))
      .send({ trainerId: tr2Id })
      .expect(201);
    const asg = await http(app).get(`/api/v1/staff/${trId}/assignments`).set(auth(ba)).expect(200);
    expect(asg.body.data.assignments[0]).toMatchObject({ current: true, batch: { code: 'P5A' } });
    await http(app).get(`/api/v1/staff/${tr2Id}/assignments`).set(auth(ba)).expect(404);
  });

  it('offline admission: one transaction, server-side branch + ID, replay, duplicates, rollback', async () => {
    const email = `adm-${rnd()}@a.test`;
    const k = key();
    const payload = {
      student: {
        fullName: 'Ravi Kumar',
        email,
        dob: '2005-04-10',
        guardian: { name: 'Mohan', phone: '+919811111111', relation: 'father' },
      },
      batchId: batchA,
      feePlanId: plan,
      discount: { kind: 'flat', value: 500, reason: 'Sibling' },
      payment: { amount: 3000, mode: 'cash' },
    };
    const r = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', k)
      .send(payload)
      .expect(201);
    studentId = r.body.data.student.id;
    expect(r.body.data.student.studentCode).toMatch(/^STU-/);
    expect(r.body.data.student.homeBranch.id).toBe(A.branchA);
    expect(r.body.data.payment).toMatchObject({ amount: '3000.00', mode: 'cash' });
    expect(r.body.data.payment.receiptNo).toMatch(/^RCP-/);
    expect(typeof r.body.data.temporaryPassword).toBe('string');
    const fee = await http(app)
      .get(`/api/v1/fee-accounts/${r.body.data.feeAccountId}`)
      .set(auth(ba))
      .expect(200);
    expect(fee.body.data).toMatchObject({
      netAmount: '9500.00',
      paidAmount: '3000.00',
      balanceAmount: '6500.00',
    });

    // Double click: same key -> 200 replay, koi naya student nahi
    const again = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', k)
      .send(payload)
      .expect(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.data.student.id).toBe(studentId);
    expect(again.body.data.temporaryPassword).toBeUndefined();

    const dupEmail = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', key())
      .send(payload)
      .expect(409);
    expect(dupEmail.body.error.code).toBe('ACCOUNT_EXISTS');
    const same = { ...payload, student: { ...payload.student, email: `x-${rnd()}@a.test` } };
    const maybe = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', key())
      .send(same)
      .expect(409);
    expect(maybe.body.error.code).toBe('POSSIBLE_DUPLICATE');

    // Payment fail (balance se zyada) -> poora rollback: student bhi nahi bana
    const failEmail = `fail-${rnd()}@a.test`;
    const fail = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', key())
      .send({
        ...payload,
        student: { fullName: 'Rollback Test', email: failEmail },
        payment: { amount: 99999, mode: 'cash' },
      })
      .expect(422);
    expect(fail.body.error.code).toBe('AMOUNT_EXCEEDS_BALANCE');
    expect(await prisma.user.count({ where: { email: failEmail } })).toBe(0);

    // Doosri branch ka batch: BA ko nahi
    await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .send({ student: { fullName: 'Cross', email: `c-${rnd()}@a.test` }, batchId: batchB })
      .expect(404);
    // Payment ke saath key zaroori
    const nokey = await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .send({ ...payload, student: { fullName: 'No Key', email: `nk-${rnd()}@a.test` } })
      .expect(422);
    expect(nokey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    // Walk-in (sirf phone) + UPI: Branch Admin
    await http(app)
      .post('/api/v1/admissions')
      .set(auth(ba))
      .set('Idempotency-Key', key())
      .send({
        student: { fullName: 'Reception Walkin', phone: `+9198${String(rnd()).padStart(8, '0')}` },
        batchId: batchA,
        feePlanId: plan,
        payment: { amount: 1000, mode: 'upi', upiReference: `UTR${rnd()}` },
      })
      .expect(201);
    // Accountant admission nahi kar sakta (sirf fees)
    await http(app)
      .post('/api/v1/admissions')
      .set(auth(acc))
      .send({ student: { fullName: 'Acc', email: `ac-${rnd()}@a.test` }, batchId: batchA })
      .expect(403);
    // Trainer nahi
    await http(app)
      .post('/api/v1/admissions')
      .set(auth(tr))
      .send({ student: { fullName: 'T', email: `t-${rnd()}@a.test` }, batchId: batchA })
      .expect(403);
  });

  it('student attendance: trainer today + own batch; BA correction keeps history; reports', async () => {
    const students = (
      await http(app).get(`/api/v1/batches/${batchA}/students`).set(auth(tr)).expect(200)
    ).body.data as { id: string }[];
    const records = students.map((s, i) => ({
      studentId: s.id,
      status: i === 0 ? 'present' : 'absent',
    }));
    const m = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, records })
      .expect(201);
    sessionId = m.body.data.id;
    expect(m.body.data.startsAt).toBe('07:00');
    expect(m.body.data.summary.total).toBe(students.length);
    await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, records })
      .expect(409);
    const past = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, date: day(-1), records })
      .expect(422);
    expect(past.body.error.code).toBe('ONLY_TODAY');
    await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchB, records })
      .expect(404);
    await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr2))
      .send({ batchId: batchA, records })
      .expect(404);
    const fut = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(ba))
      .send({ batchId: batchA, date: day(1), records })
      .expect(422);
    expect(fut.body.error.code).toBe('FUTURE_DATE');
    const notIn = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(ba))
      .send({ batchId: batchA, date: day(-2), records: [{ studentId: trId, status: 'present' }] })
      .expect(422);
    expect(notIn.body.error.code).toBe('NOT_ENROLLED');

    // Correction: trainer nahi; BA reason ke saath; purani value save
    await http(app)
      .put(`/api/v1/attendance/sessions/${sessionId}/records/${studentId}`)
      .set(auth(tr))
      .send({ status: 'late', reason: 'Traffic' })
      .expect(403);
    const c = await http(app)
      .put(`/api/v1/attendance/sessions/${sessionId}/records/${studentId}`)
      .set(auth(ba))
      .send({ status: 'late', reason: 'Bus late tha' })
      .expect(200);
    expect(
      c.body.data.records.find((r: { studentId: string }) => r.studentId === studentId).status,
    ).toBe('late');
    const corr = await prisma.attendanceCorrection.findFirst({
      where: { targetId: `${sessionId}:${studentId}` },
    });
    expect(corr).toMatchObject({ reason: 'Bus late tha', correctedById: baId });
    expect(corr?.beforeValue).toEqual({ status: expect.any(String) });
    await http(app)
      .put(`/api/v1/attendance/sessions/${sessionId}/records/${studentId}`)
      .set(auth(ba))
      .send({ status: 'late', reason: 'again' })
      .expect(422);
    await http(app)
      .put(`/api/v1/attendance/sessions/${sessionId}/records/${studentId}`)
      .set(auth(saB))
      .send({ status: 'present', reason: 'x x x' })
      .expect(404);

    const daily = (await http(app).get('/api/v1/attendance/daily').set(auth(ba)).expect(200)).body
      .data;
    expect(daily.totals).toMatchObject({ batches: 1, marked: 1 });
    expect(daily.batches[0].batch.code).toBe('P5A');
    const rep = (
      await http(app).get(`/api/v1/attendance/report?batchId=${batchA}`).set(auth(ba)).expect(200)
    ).body.data;
    expect(rep.batches[0]).toMatchObject({ sessions: 1, total: students.length });
    expect(rep.students.find((s: { userId: string }) => s.userId === studentId)).toMatchObject({
      late: 1,
      pct: 100,
    });
    const st = (
      await http(app).get(`/api/v1/attendance/students/${studentId}`).set(auth(ba)).expect(200)
    ).body.data;
    expect(st.summary).toMatchObject({ total: 1, late: 1, pct: 100 });
    await http(app).get(`/api/v1/attendance/students/${studentId}`).set(auth(saB)).expect(404);
    await http(app).get(`/api/v1/attendance/daily?branchId=${A.branchB}`).set(auth(ba)).expect(403);
  });

  it('holidays: branch-scoped; institute-wide only SA; blocks attendance', async () => {
    await http(app)
      .post('/api/v1/holidays')
      .set(auth(ba))
      .send({ date: day(-1), title: 'Local festival', branchId: A.branchA })
      .expect(201);
    await http(app)
      .post('/api/v1/holidays')
      .set(auth(ba))
      .send({ date: day(-1), title: 'Dup', branchId: A.branchA })
      .expect(409);
    await http(app)
      .post('/api/v1/holidays')
      .set(auth(ba))
      .send({ date: day(5), title: 'All branches' })
      .expect(403);
    await http(app)
      .post('/api/v1/holidays')
      .set(auth(ba))
      .send({ date: day(5), title: 'Branch B day', branchId: A.branchB })
      .expect(403);
    await http(app)
      .post('/api/v1/holidays')
      .set(auth(sa))
      .send({ date: day(10), title: 'Institute day' })
      .expect(201);
    const students = (
      await http(app).get(`/api/v1/batches/${batchA}/students`).set(auth(ba)).expect(200)
    ).body.data as { id: string }[];
    const h = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(ba))
      .send({
        batchId: batchA,
        date: day(-1),
        records: [{ studentId: students[0].id, status: 'present' }],
      })
      .expect(422);
    expect(h.body.error.code).toBe('HOLIDAY');
    const list = (
      await http(app)
        .get(`/api/v1/holidays?from=${day(-1)}`)
        .set(auth(ba))
        .expect(200)
    ).body.data;
    expect(list.map((x: { title: string }) => x.title)).toEqual([
      'Local festival',
      'Institute day',
    ]);
    // Student bhi dekh sakta hai (apni branch + institute)
    const other = (await http(app).get('/api/v1/holidays').set(auth(saB)).expect(200)).body.data;
    expect(other).toHaveLength(0);
  });

  it('staff attendance: check-in/out, manual entry audited, no self-edit, daily + monthly', async () => {
    // No zone / branch location yet: app attendance is refused (it could be marked from anywhere)
    const none = await http(app).post('/api/v1/attendance/me/check-in').set(auth(tr)).send({}).expect(422);
    expect(none.body.error.code).toBe('ZONE_NOT_SET');
    // Zones below 50 m are refused (indoor GPS is not that precise)
    const here = { latitude: 28.6304, longitude: 77.2773 };
    await http(app)
      .post('/api/v1/attendance-zones')
      .set(auth(ba))
      .send({ branchId: A.branchA, name: 'Tiny', ...here, radiusM: 20, appliesTo: 'staff' })
      .expect(400);
    await http(app)
      .post('/api/v1/attendance-zones')
      .set(auth(ba))
      .send({ branchId: A.branchA, name: 'Office', ...here, radiusM: 100, appliesTo: 'staff' })
      .expect(201);
    const at = { lat: 28.6305, lng: 77.2774, accuracyM: 15 };
    const ci = await http(app).post('/api/v1/attendance/me/check-in').set(auth(tr)).send(at).expect(201);
    expect(ci.body.data).toMatchObject({ verdict: 'ok' });
    await http(app).post('/api/v1/attendance/me/check-in').set(auth(tr)).send(at).expect(409);
    await http(app).post('/api/v1/attendance/me/check-out').set(auth(tr)).send(at).expect(200);
    await http(app).post('/api/v1/attendance/me/check-out').set(auth(tr)).send(at).expect(409);
    await http(app).post('/api/v1/attendance/me/check-in').set(auth(sa)).send({}).expect(403);

    const recUser = await prisma.staffProfile.findFirstOrThrow({
      where: { instituteId: A.instituteId, staffType: 'accountant' },
    });
    const man = await http(app)
      .post('/api/v1/attendance/staff/manual')
      .set(auth(ba))
      .send({
        staffId: recUser.userId,
        date: day(),
        checkIn: '10:30',
        checkOut: '18:00',
        reason: 'Phone kharab tha',
      })
      .expect(201);
    expect(man.body.data).toMatchObject({ checkIn: '10:30', checkOut: '18:00', late: true });
    await http(app)
      .post('/api/v1/attendance/staff/manual')
      .set(auth(ba))
      .send({ staffId: baId, date: day(), checkIn: '09:00', reason: 'self' })
      .expect(403);
    await http(app)
      .post('/api/v1/attendance/staff/manual')
      .set(auth(ba))
      .send({ staffId: tr2Id, date: day(), checkIn: '09:00', reason: 'other branch' })
      .expect(404);
    const fix = await http(app)
      .patch(`/api/v1/attendance/staff/records/${man.body.data.id}`)
      .set(auth(ba))
      .send({ checkIn: '09:05', reason: 'Register dekha' })
      .expect(200);
    expect(fix.body.data).toMatchObject({ checkIn: '09:05', late: false });
    const corr = await prisma.attendanceCorrection.findMany({
      where: { targetId: man.body.data.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(corr.map((c) => c.reason)).toEqual(['Phone kharab tha', 'Register dekha']);
    expect(corr[1].beforeValue).toMatchObject({ checkIn: '10:30' });

    const d = (await http(app).get('/api/v1/attendance/staff/daily').set(auth(ba)).expect(200)).body
      .data;
    expect(d.totals).toMatchObject({ staff: 3, present: 2 });
    expect(d.staff.some((s: { staff: { id: string } }) => s.staff.id === tr2Id)).toBe(false);
    const mo = (
      await http(app)
        .get(`/api/v1/attendance/staff/monthly?month=${day().slice(0, 7)}`)
        .set(auth(ba))
        .expect(200)
    ).body.data;
    expect(mo.staff.find((s: { staff: { id: string } }) => s.staff.id === trId)).toMatchObject({
      present: 1,
    });
    await http(app).get('/api/v1/attendance/staff/daily').set(auth(tr)).expect(403);
    await http(app).get('/api/v1/attendance/staff/daily').set(auth(acc)).expect(403);
  });

  it('announcements: branch -> students notified; scheduled hidden; scope enforced', async () => {
    const r = await http(app)
      .post('/api/v1/announcements')
      .set(auth(ba))
      .send({
        title: 'Fees reminder',
        body: 'Please pay by 5th',
        scope: 'branch',
        branchId: A.branchA,
        audience: 'students',
      })
      .expect(201);
    expect(r.body.data.notified).toBeGreaterThanOrEqual(1);
    const n = await prisma.notification.count({
      where: { userId: studentId, title: 'Fees reminder' },
    });
    expect(n).toBe(1);
    expect(
      await prisma.notification.count({ where: { userId: trId, title: 'Fees reminder' } }),
    ).toBe(0);
    await http(app)
      .post('/api/v1/announcements')
      .set(auth(ba))
      .send({ title: 'All', body: 'All branches', scope: 'institute' })
      .expect(403);
    await http(app)
      .post('/api/v1/announcements')
      .set(auth(ba))
      .send({ title: 'Branch B', body: 'Branch B', scope: 'branch', branchId: A.branchB })
      .expect(403);
    await http(app)
      .post('/api/v1/announcements')
      .set(auth(tr))
      .send({ title: 'Trainer try', body: 'Branch', scope: 'branch', branchId: A.branchA })
      .expect(403);
    await http(app)
      .post('/api/v1/announcements')
      .set(auth(tr))
      .send({ title: 'Class test', body: 'Kal test hai', scope: 'batch', batchId: batchA })
      .expect(201);
    const later = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const sch = await http(app)
      .post('/api/v1/announcements')
      .set(auth(ba))
      .send({
        title: 'Future',
        body: 'Scheduled one',
        scope: 'branch',
        branchId: A.branchA,
        publishAt: later,
      })
      .expect(201);
    expect(sch.body.data).toMatchObject({ published: false, notified: 0 });
    const mgr = await http(app)
      .get('/api/v1/announcements?status=scheduled')
      .set(auth(ba))
      .expect(200);
    expect(mgr.body.meta.total).toBe(1);
    await http(app)
      .patch(`/api/v1/announcements/${r.body.data.id}`)
      .set(auth(ba))
      .send({ publishAt: later })
      .expect(422);
    await http(app)
      .patch(`/api/v1/announcements/${r.body.data.id}`)
      .set(auth(ba))
      .send({ body: 'Pay by 5th please' })
      .expect(200);
    await http(app).delete(`/api/v1/announcements/${r.body.data.id}`).set(auth(saB)).expect(404);
    const feed = await http(app).get('/api/v1/me/announcements').set(auth(tr)).expect(200);
    expect(feed.body.data.map((x: { title: string }) => x.title)).toEqual(['Class test']);
  });

  it('expenses: branch scope, decimal totals, no delete (SA void only), roles', async () => {
    await http(app)
      .post('/api/v1/expenses')
      .set(auth(ba))
      .send({ branchId: A.branchA, category: 'electricity', amount: 1234.5, spentOn: day() })
      .expect(201);
    await http(app)
      .post('/api/v1/expenses')
      .set(auth(acc))
      .send({ branchId: A.branchA, category: 'stationery', amount: 0.1, spentOn: day() })
      .expect(201);
    const x = await http(app)
      .post('/api/v1/expenses')
      .set(auth(ba))
      .send({ branchId: A.branchA, category: 'other', amount: 0.2, spentOn: day() })
      .expect(201);
    await http(app)
      .post('/api/v1/expenses')
      .set(auth(ba))
      .send({ branchId: A.branchB, category: 'rent', amount: 100, spentOn: day() })
      .expect(403);
    await http(app)
      .post('/api/v1/expenses')
      .set(auth(ba))
      .send({ branchId: A.branchA, category: 'rent', amount: 100, spentOn: day(2) })
      .expect(422);
    const l = await http(app).get('/api/v1/expenses').set(auth(ba)).expect(200);
    expect(l.body.totals.amount).toBe('1234.80');
    await http(app)
      .post(`/api/v1/expenses/${x.body.data.id}/void`)
      .set(auth(ba))
      .send({ reason: 'Galat entry' })
      .expect(403);
    await http(app)
      .post(`/api/v1/expenses/${x.body.data.id}/void`)
      .set(auth(sa))
      .send({ reason: 'Galat entry' })
      .expect(204);
    const l2 = await http(app).get('/api/v1/expenses').set(auth(ba)).expect(200);
    expect(l2.body.totals.amount).toBe('1234.60');
    expect(await prisma.expense.count({ where: { id: x.body.data.id } })).toBe(1); // row rehti hai
    await http(app).get('/api/v1/expenses').set(auth(tr)).expect(403);
    const other = await http(app).get('/api/v1/expenses').set(auth(saB)).expect(200);
    expect(other.body.meta.total).toBe(0);
  });

  it('employees + dashboard: BA can add accountant, not admins or receptionist; overview has today data', async () => {
    const e = await http(app)
      .post('/api/v1/staff')
      .set(auth(ba))
      .send({
        fullName: 'New Accountant',
        email: `na-${rnd()}@a.test`,
        staffType: 'accountant',
        branchId: A.branchA,
      })
      .expect(201);
    expect(e.body.data.staff.roles[0].key).toBe('accountant');
    await http(app)
      .post('/api/v1/staff')
      .set(auth(ba))
      .send({
        fullName: 'No',
        email: `no-${rnd()}@a.test`,
        staffType: 'branch_admin',
        branchId: A.branchA,
      })
      .expect(403);
    await http(app)
      .post('/api/v1/staff')
      .set(auth(ba))
      .send({
        fullName: 'Other',
        email: `ob-${rnd()}@a.test`,
        staffType: 'accountant',
        branchId: A.branchB,
      })
      .expect(403);
    // Receptionist role ab nahi hai (BA khud yeh kaam karta hai)
    await http(app)
      .post('/api/v1/staff')
      .set(auth(ba))
      .send({
        fullName: 'Rec',
        email: `rc-${rnd()}@a.test`,
        staffType: 'receptionist',
        branchId: A.branchA,
      })
      .expect(400);
    const retired = await prisma.role.findFirst({
      where: { instituteId: null, key: 'receptionist' },
    });
    if (retired)
      expect(await prisma.rolePermission.count({ where: { roleId: retired.id } })).toBe(0);
    // Accountant staff module / audit nahi dekh sakta
    await http(app).get('/api/v1/staff').set(auth(acc)).expect(403);
    await http(app).get('/api/v1/audit-logs').set(auth(acc)).expect(403);
    await http(app).get('/api/v1/students').set(auth(acc)).expect(403);

    const o = (await http(app).get('/api/v1/reports/overview').set(auth(ba)).expect(200)).body.data;
    expect(o.employees).toEqual({ accountants: 2 });
    expect(o.finance).toMatchObject({ collectedToday: '4000.00', paymentsToday: '2' });
    expect(o.attendance.students).toMatchObject({ marked: 1 });
    expect(o.attendance.staff).toMatchObject({ present: 2 });
    const t = (await http(app).get('/api/v1/reports/trends?months=2').set(auth(ba)).expect(200))
      .body.data;
    expect(t.months[1].attendancePct).toBe(50); // 2 records: 1 late (aaya), 1 absent
    const adm = await http(app)
      .get(`/api/v1/students?from=${day()}&to=${day()}`)
      .set(auth(ba))
      .expect(200);
    expect(adm.body.meta.total).toBe(2);
    const act = await http(app)
      .get('/api/v1/audit-logs?action=attendance.')
      .set(auth(ba))
      .expect(200);
    expect(act.body.meta.total).toBeGreaterThanOrEqual(2);
  });
});
