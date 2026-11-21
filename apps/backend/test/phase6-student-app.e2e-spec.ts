import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const IST = 5.5 * 3_600_000;
const day = (offset = 0) =>
  new Date(Date.now() + IST + offset * 86_400_000).toISOString().slice(0, 10);
const PASSWORD = 'Student-pass-2026';

describe('Phase 6 student app APIs (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, ba: Tokens, tr: Tokens, st1: Tokens, st2: Tokens;
  let st1Id: string, st2Id: string;
  let course: string, plan: string, batchA: string, batchB: string;
  let requestId: string, sessionId: string;

  const register = (extra: Record<string, unknown>) =>
    http(app)
      .post('/api/v1/auth/register')
      .send({ instituteSlug: A.slug, password: PASSWORD, ...extra });
  const loginAs = async (email: string) =>
    (
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: PASSWORD })
        .expect(200)
    ).body.data as Tokens;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p6');
    const s = await createUser(prisma, A, 'super_admin');
    const b = await createUser(prisma, A, 'branch_admin', A.branchA);
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    for (const [u, type] of [
      [b, 'branch_admin'],
      [t, 'trainer'],
    ] as const) {
      await prisma.staffProfile.create({
        data: {
          userId: u.id,
          instituteId: A.instituteId,
          staffType: type,
          fullName: `Staff ${type}`,
          employeeCode: `E${rnd()}`,
        },
      });
    }
    [sa, ba, tr] = await Promise.all([s, b, t].map((u) => login(app, A, u)));

    course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(sa))
        .send({ code: `P6${rnd()}`, title: 'Flutter Basics', baseFee: 12000, status: 'published' })
        .expect(201)
    ).body.data.id;
    plan = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(sa))
        .send({
          courseId: course,
          name: '2 EMI',
          totalAmount: 12000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 6000 },
            { seq: 2, dueAfterDays: 30, amount: 6000 },
          ],
        })
        .expect(201)
    ).body.data.id;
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
            schedule: {
              days: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'],
              start: '07:00',
              end: '09:00',
            },
            courseIds: [course],
          })
          .expect(201)
      ).body.data.id as string;
      await http(app)
        .patch(`/api/v1/batches/${id}`)
        .set(auth(sa))
        .send({ status: 'running' })
        .expect(200);
      return id;
    };
    batchA = await batch(A.branchA, 'P6A');
    batchB = await batch(A.branchB, 'P6B');
    await http(app)
      .post(`/api/v1/batches/${batchA}/trainers`)
      .set(auth(sa))
      .send({ trainerId: t.id })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('public branches + registration creates profile with backend Student ID', async () => {
    const pub = await http(app).get(`/api/v1/public/branches?instituteSlug=${A.slug}`).expect(200);
    expect(pub.body.data.branches.map((b: { code: string }) => b.code).sort()).toEqual([
      'BRA',
      'BRB',
    ]);
    expect(pub.body.data.branches[0].phone).toBeUndefined();
    await http(app).get('/api/v1/public/branches?instituteSlug=no-such-inst').expect(404);

    // fullName without branchId -> 400
    await register({ email: `x-${rnd()}@p6.test`, fullName: 'No Branch' }).expect(400);

    const email1 = `s1-${rnd()}@p6.test`;
    const r1 = await register({
      email: email1,
      phone: `+9198${String(rnd()).padStart(8, '0')}`,
      fullName: 'Rahul Singh',
      branchId: A.branchA,
      dob: '2007-05-14',
      address: 'Civil Lines, Kanpur',
      guardian: { name: 'Ramesh Singh', phone: '+919811112222', relation: 'father' },
    }).expect(201);
    expect(r1.body.data.studentCode).toMatch(/^STU-BRA-\d{4}-\d{5}$/);
    st1Id = r1.body.data.userId;
    st1 = await loginAs(email1);
    const prof = await http(app).get('/api/v1/me/profile').set(auth(st1)).expect(200);
    expect(prof.body.data.studentCode).toBe(r1.body.data.studentCode);
    expect(prof.body.data.homeBranch.id).toBe(A.branchA);
    expect(prof.body.data.guardians[0].name).toBe('Ramesh Singh');
    expect(prof.body.data.batches).toEqual([]);

    const email2 = `s2-${rnd()}@p6.test`;
    const r2 = await register({
      email: email2,
      fullName: 'Sneha Iyer',
      branchId: A.branchA,
    }).expect(201);
    st2Id = r2.body.data.userId;
    st2 = await loginAs(email2);
    expect(st2Id).not.toBe(st1Id);
  });

  it('course batches are limited to the home branch; admission request flow', async () => {
    const cb = await http(app)
      .get(`/api/v1/me/courses/${course}/batches`)
      .set(auth(st1))
      .expect(200);
    expect(cb.body.data.batches.map((b: { id: string }) => b.id)).toEqual([batchA]);
    expect(cb.body.data.batches[0].seatsLeft).toBe(10);
    expect(cb.body.data.feePlans[0].totalAmount).toBe('12000.00');

    // batch of another branch -> 404
    await http(app)
      .post('/api/v1/me/admission-requests')
      .set(auth(st1))
      .send({ courseId: course, batchId: batchB })
      .expect(404);
    const created = await http(app)
      .post('/api/v1/me/admission-requests')
      .set(auth(st1))
      .send({ courseId: course, batchId: batchA, note: 'Morning batch please' })
      .expect(201);
    requestId = created.body.data.id;
    expect(created.body.data.status).toBe('pending');
    const dup = await http(app)
      .post('/api/v1/me/admission-requests')
      .set(auth(st1))
      .send({ courseId: course })
      .expect(409);
    expect(dup.body.error.code).toBe('REQUEST_PENDING');

    // isolation: other student cannot cancel / see it
    await http(app)
      .post(`/api/v1/me/admission-requests/${requestId}/cancel`)
      .set(auth(st2))
      .expect(404);
    const mine2 = await http(app).get('/api/v1/me/admission-requests').set(auth(st2)).expect(200);
    expect(mine2.body.data).toEqual([]);
    // students / trainers cannot use admin endpoints
    await http(app).get('/api/v1/admission-requests').set(auth(st1)).expect(403);
    await http(app)
      .post(`/api/v1/admission-requests/${requestId}/approve`)
      .set(auth(st1))
      .send({})
      .expect(403);
    await http(app).get('/api/v1/admission-requests').set(auth(tr)).expect(403);

    // BA sees it (with notification) and approves with a fee plan
    const list = await http(app)
      .get('/api/v1/admission-requests?status=pending')
      .set(auth(ba))
      .expect(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toContain(requestId);
    const ok = await http(app)
      .post(`/api/v1/admission-requests/${requestId}/approve`)
      .set(auth(ba))
      .send({ feePlanId: plan })
      .expect(201);
    expect(ok.body.data.status).toBe('approved');
    expect(ok.body.data.enrollmentId).toBeTruthy();
    await http(app)
      .post(`/api/v1/admission-requests/${requestId}/approve`)
      .set(auth(ba))
      .send({ feePlanId: plan })
      .expect(409);

    const enr = await prisma.studentEnrollment.findUniqueOrThrow({
      where: { id: ok.body.data.enrollmentId },
    });
    expect(enr.source).toBe('online');
    expect(enr.studentId).toBe(st1Id);
    const prof = await http(app).get('/api/v1/me/profile').set(auth(st1)).expect(200);
    expect(prof.body.data.batches.map((b: { id: string }) => b.id)).toEqual([batchA]);
    const fees = await http(app).get('/api/v1/me/fees').set(auth(st1)).expect(200);
    expect(JSON.stringify(fees.body.data)).toContain('12000.00');
    const n = await prisma.notification.findFirst({
      where: { userId: st1Id, title: 'Admission approved' },
    });
    expect(n).toBeTruthy();

    // already enrolled -> cannot request again
    const again = await http(app)
      .post('/api/v1/me/admission-requests')
      .set(auth(st1))
      .send({ courseId: course })
      .expect(409);
    expect(again.body.error.code).toBe('ALREADY_ENROLLED');

    // reject path (reason required)
    const r2 = await http(app)
      .post('/api/v1/me/admission-requests')
      .set(auth(st2))
      .send({ courseId: course })
      .expect(201);
    await http(app)
      .post(`/api/v1/admission-requests/${r2.body.data.id}/reject`)
      .set(auth(ba))
      .send({})
      .expect(400);
    const rej = await http(app)
      .post(`/api/v1/admission-requests/${r2.body.data.id}/reject`)
      .set(auth(ba))
      .send({ note: 'Batch is full this month' })
      .expect(201);
    expect(rej.body.data.status).toBe('rejected');
    expect(rej.body.data.decisionNote).toBe('Batch is full this month');
  });

  it('own attendance only; correction request goes through audited correction', async () => {
    const m = await http(app)
      .post('/api/v1/attendance/sessions')
      .set(auth(tr))
      .send({ batchId: batchA, records: [{ studentId: st1Id, status: 'absent' }] });
    expect(m.status).toBe(201);
    sessionId = m.body.data.id;

    const att = await http(app).get('/api/v1/me/attendance').set(auth(st1)).expect(200);
    expect(att.body.data.overall.absent).toBe(1);
    expect(att.body.data.overall.total).toBe(1);
    expect(att.body.data.records[0]).toMatchObject({ sessionId, status: 'absent' });
    expect(att.body.data.byBatch[0].batch.id).toBe(batchA);
    const other = await http(app).get('/api/v1/me/attendance').set(auth(st2)).expect(200);
    expect(other.body.data.overall.total).toBe(0);
    // staff have no student profile
    await http(app).get('/api/v1/me/attendance').set(auth(ba)).expect(404);

    // st2 is not in this session -> 404; same status -> 422
    await http(app)
      .post('/api/v1/me/attendance-corrections')
      .set(auth(st2))
      .send({ sessionId, requestedStatus: 'present', reason: 'I was there' })
      .expect(404);
    const same = await http(app)
      .post('/api/v1/me/attendance-corrections')
      .set(auth(st1))
      .send({ sessionId, requestedStatus: 'absent', reason: 'Same status' })
      .expect(422);
    expect(same.body.error.code).toBe('NO_CHANGE');
    const c = await http(app)
      .post('/api/v1/me/attendance-corrections')
      .set(auth(st1))
      .send({ sessionId, requestedStatus: 'present', reason: 'I was in class, sat at the back' })
      .expect(201);
    expect(c.body.data).toMatchObject({ currentStatus: 'absent', requestedStatus: 'present' });
    await http(app)
      .post('/api/v1/me/attendance-corrections')
      .set(auth(st1))
      .send({ sessionId, requestedStatus: 'late', reason: 'Another one' })
      .expect(409);
    const pend = await http(app).get('/api/v1/me/attendance').set(auth(st1)).expect(200);
    expect(pend.body.data.records[0].pendingCorrection).toBe('present');

    // trainer can read but not decide
    await http(app)
      .post(`/api/v1/attendance-correction-requests/${c.body.data.id}/approve`)
      .set(auth(tr))
      .send({})
      .expect(403);
    const ok = await http(app)
      .post(`/api/v1/attendance-correction-requests/${c.body.data.id}/approve`)
      .set(auth(ba))
      .send({ note: 'Verified with trainer' })
      .expect(201);
    expect(ok.body.data.status).toBe('approved');
    const after = await http(app).get('/api/v1/me/attendance').set(auth(st1)).expect(200);
    expect(after.body.data.records[0].status).toBe('present');
    const hist = await prisma.attendanceCorrection.findFirst({
      where: { targetId: `${sessionId}:${st1Id}` },
    });
    expect(hist?.beforeValue).toEqual({ status: 'absent' });
    expect(hist?.afterValue).toEqual({ status: 'present' });
  });

  it('support contacts come from the DB', async () => {
    const s = await http(app).get('/api/v1/me/support').set(auth(st1)).expect(200);
    expect(s.body.data.branch.name).toBe('Branch A');
    expect(s.body.data.institute.name).toMatch(/^Test p6/);
  });
});
