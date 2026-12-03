import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const today = () => new Date().toISOString().slice(0, 10);

describe('Phase 4 Super Admin APIs: reports, audit, notifications, admin reset (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, trA: Tokens, saB: Tokens;
  let saAId: string, baAId: string, trAId: string;
  let paymentId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p4a');
    B = await createWorld(prisma, 'p4b');
    const sa = await createUser(prisma, A, 'super_admin');
    const ba = await createUser(prisma, A, 'branch_admin', A.branchA);
    const tr = await createUser(prisma, A, 'trainer', A.branchA);
    saAId = sa.id;
    baAId = ba.id;
    trAId = tr.id;
    // reports / staff screens ko staff profile chahiye
    await prisma.staffProfile.createMany({
      data: [
        {
          userId: ba.id,
          instituteId: A.instituteId,
          staffType: 'branch_admin',
          fullName: 'BA One',
          employeeCode: `E${rnd()}`,
        },
        {
          userId: tr.id,
          instituteId: A.instituteId,
          staffType: 'trainer',
          fullName: 'Trainer One',
          employeeCode: `E${rnd()}`,
        },
      ],
    });
    saA = await login(app, A, sa);
    baA = await login(app, A, ba);
    trA = await login(app, A, tr);
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    // Branch A: course + plan + batch + 1 student + payment ; Branch B: 1 student
    const course = (
      await http(app)
        .post('/api/v1/courses')
        .set(auth(saA))
        .send({ code: `R${rnd()}`, title: 'Reports', baseFee: 12000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const plan = (
      await http(app)
        .post('/api/v1/fee-plans')
        .set(auth(saA))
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
    ).body.data.id as string;
    const batch = (
      await http(app)
        .post('/api/v1/batches')
        .set(auth(saA))
        .send({
          branchId: A.branchA,
          code: 'RA1',
          name: 'Reports A1',
          startDate: today(),
          capacity: 10,
          schedule: { days: ['MON'], start: '07:00', end: '09:00' },
          courseIds: [course],
        })
        .expect(201)
    ).body.data.id as string;
    const s = (
      await http(app)
        .post('/api/v1/students')
        .set(auth(saA))
        .send({ branchId: A.branchA, fullName: 'Report Student', email: `rs-${rnd()}@a.test` })
        .expect(201)
    ).body.data.student.id as string;
    await http(app)
      .post('/api/v1/students')
      .set(auth(saA))
      .send({ branchId: A.branchB, fullName: 'Other Branch', email: `ob-${rnd()}@a.test` })
      .expect(201);
    const acc = (
      await http(app)
        .post('/api/v1/enrollments')
        .set(auth(saA))
        .send({ studentId: s, batchId: batch, feePlanId: plan })
        .expect(201)
    ).body.data.feeAccount.id as string;
    paymentId = (
      await http(app)
        .post('/api/v1/payments')
        .set(auth(baA))
        .set('Idempotency-Key', `p4-${rnd()}-${rnd()}`)
        .send({ feeAccountId: acc, amount: 5000, mode: 'cash' })
        .expect(201)
    ).body.data.id as string;
  });

  afterAll(async () => {
    await app.close();
  });

  it('overview: real counts; BA sees only own branch; trainer gets no money', async () => {
    const sa = (await http(app).get('/api/v1/reports/overview').set(auth(saA)).expect(200)).body
      .data;
    expect(sa).toMatchObject({
      branches: { total: 2, active: 2, inactive: 0 },
      students: { total: 2, active: 1 },
      trainers: 1,
      branchAdmins: 1,
      batches: { total: 1 },
      today: { admissions: 2, enrollments: 1 },
      // Phase 5: aaj ki asli attendance (koi session nahi = 0, pct null)
      attendance: { students: { total: 0, pct: null }, staff: { staff: 2, present: 0 } },
    });
    expect(sa.finance).toMatchObject({ totalCollected: '5000.00', pendingFees: '7000.00' });

    const ba = (await http(app).get('/api/v1/reports/overview').set(auth(baA)).expect(200)).body
      .data;
    expect(ba).toMatchObject({ branches: { total: 1 }, students: { total: 1 } });

    const tr = (await http(app).get('/api/v1/reports/overview').set(auth(trA)).expect(200)).body
      .data;
    expect(tr.finance).toBeNull();

    // doosra institute: apne hi numbers (A ka kuch nahi)
    const b = (await http(app).get('/api/v1/reports/overview').set(auth(saB)).expect(200)).body
      .data;
    expect(b).toMatchObject({ students: { total: 0 }, finance: { totalCollected: '0.00' } });

    // BA doosri branch ka filter -> 403
    await http(app)
      .get(`/api/v1/reports/overview?branchId=${A.branchB}`)
      .set(auth(baA))
      .expect(403);
    await http(app)
      .get(`/api/v1/reports/overview?branchId=${A.branchA}`)
      .set(auth(saB))
      .expect(404);
  });

  it('trends + branch summary + finance + academic', async () => {
    const t = (await http(app).get('/api/v1/reports/trends?months=3').set(auth(saA)).expect(200))
      .body.data;
    expect(t.months).toHaveLength(3);
    const cur = t.months[2];
    expect(cur).toMatchObject({ admissions: 2, enrollments: 1, collection: '5000.00' });
    const tt = (await http(app).get('/api/v1/reports/trends').set(auth(trA)).expect(200)).body.data;
    expect(tt.months.every((m: { collection: unknown }) => m.collection === null)).toBe(true);

    const br = (await http(app).get('/api/v1/reports/branches').set(auth(saA)).expect(200)).body
      .data;
    const a = br.branches.find((x: { id: string }) => x.id === A.branchA);
    expect(a).toMatchObject({
      students: 1,
      activeEnrollments: 1,
      trainers: 1,
      collected: '5000.00',
      pendingFees: '7000.00',
    });

    const f = (await http(app).get('/api/v1/reports/finance').set(auth(saA)).expect(200)).body.data;
    expect(f).toMatchObject({
      collected: { amount: '5000.00', count: 1 },
      pendingFees: { amount: '7000.00' },
    });
    expect(f.byMode).toEqual([{ mode: 'cash', amount: '5000.00', count: 1 }]);
    await http(app).get('/api/v1/reports/finance').set(auth(trA)).expect(403);
    const bad = await http(app)
      .get('/api/v1/reports/finance?from=2026-12-01&to=2026-11-01')
      .set(auth(saA))
      .expect(422);
    expect(bad.body.error.code).toBe('INVALID_RANGE');

    const ac = (await http(app).get('/api/v1/reports/academic').set(auth(saA)).expect(200)).body
      .data;
    expect(ac.batches[0]).toMatchObject({ code: 'RA1', capacity: 10, enrolled: 1, fillPct: 10 });
    expect(ac.courses[0]).toMatchObject({ batches: 1, activeEnrollments: 1 });
  });

  it('audit logs: scoped, filtered, secrets redacted, tenant isolated', async () => {
    await prisma.auditLog.create({
      data: {
        instituteId: A.instituteId,
        branchId: A.branchB,
        action: 'test.secret',
        entityType: 'test',
        afterValue: { password: 'x', nested: { refreshToken: 'y', ok: 1 } },
      },
    });
    const all = await http(app)
      .get('/api/v1/audit-logs?action=test.secret')
      .set(auth(saA))
      .expect(200);
    expect(all.body.data[0].after).toEqual({
      password: '[redacted]',
      nested: { refreshToken: '[redacted]', ok: 1 },
    });

    const pay = await http(app)
      .get('/api/v1/audit-logs?action=payment.')
      .set(auth(saA))
      .expect(200);
    expect(pay.body.data[0]).toMatchObject({ action: 'payment.collected', entityId: paymentId });
    expect(pay.body.data[0].actor).toMatchObject({ id: baAId, name: 'BA One' });

    // BA: sirf branch A ke logs (branch B wala test log nahi)
    const ba = await http(app)
      .get('/api/v1/audit-logs?action=test.secret')
      .set(auth(baA))
      .expect(200);
    expect(ba.body.meta.total).toBe(0);
    await http(app).get(`/api/v1/audit-logs?branchId=${A.branchB}`).set(auth(baA)).expect(403);
    await http(app).get('/api/v1/audit-logs').set(auth(trA)).expect(403);
    const other = await http(app)
      .get('/api/v1/audit-logs?action=payment.')
      .set(auth(saB))
      .expect(200);
    expect(other.body.meta.total).toBe(0);
  });

  it('notifications: refund request alerts SA; read/unread; own only; preference off', async () => {
    await http(app)
      .post(`/api/v1/payments/${paymentId}/refunds`)
      .set(auth(baA))
      .send({ amount: 1000, reason: 'Test refund' })
      .expect(201);
    const list = await http(app)
      .get('/api/v1/me/notifications?unread=true')
      .set(auth(saA))
      .expect(200);
    expect(list.body.unreadCount).toBe(1);
    expect(list.body.data[0]).toMatchObject({ title: 'Refund approval pending' });
    const id = list.body.data[0].id as string;
    // BA (requester) ko khud ki request ki notification nahi
    const baList = await http(app).get('/api/v1/me/notifications').set(auth(baA)).expect(200);
    expect(baList.body.meta.total).toBe(0);
    await http(app).post(`/api/v1/me/notifications/${id}/read`).set(auth(baA)).expect(404);
    await http(app).post(`/api/v1/me/notifications/${id}/read`).set(auth(saA)).expect(204);
    const c = await http(app)
      .get('/api/v1/me/notifications/unread-count')
      .set(auth(saA))
      .expect(200);
    expect(c.body.data.unreadCount).toBe(0);

    const prefs = await http(app)
      .put('/api/v1/me/notification-preferences')
      .set(auth(saA))
      .send({ items: [{ channel: 'in_app', category: 'fees', enabled: false }] })
      .expect(200);
    expect(prefs.body.data).toHaveLength(20); // 4 channels x 5 categories (Phase 10: + finance)
    expect(
      prefs.body.data.find(
        (p: { channel: string; category: string }) =>
          p.channel === 'in_app' && p.category === 'fees',
      ),
    ).toMatchObject({ enabled: false, delivered: true });
    await http(app)
      .put('/api/v1/me/notification-preferences')
      .set(auth(saA))
      .send({ items: [{ channel: 'fax', category: 'fees', enabled: true }] })
      .expect(400);
  });

  it('admin password reset: never returns a password; BA cannot reset SA; not self', async () => {
    // test env mein SMS/email provider nahi -> saaf 422 (link kabhi response mein nahi)
    const r = await http(app)
      .post(`/api/v1/staff/${baAId}/password-reset`)
      .set(auth(saA))
      .expect(422);
    expect(r.body.error.code).toBe('MESSAGING_DISABLED');
    expect(JSON.stringify(r.body)).not.toMatch(/token|password"/i);
    await http(app)
      .post(`/api/v1/staff/${saAId}/password-reset`)
      .set(auth(baA))
      .expect((res) => {
        expect([403, 404]).toContain(res.status);
      });
    await http(app).post(`/api/v1/staff/${saAId}/password-reset`).set(auth(saA)).expect(403);
    await http(app).post(`/api/v1/staff/${trAId}/password-reset`).set(auth(saB)).expect(404);
    await http(app).post(`/api/v1/staff/${trAId}/password-reset`).set(auth(trA)).expect(403);
  });

  it('privilege escalation: BA cannot assign roles or read role matrix', async () => {
    const roles = await http(app).get('/api/v1/roles').set(auth(saA)).expect(200);
    const saRole = roles.body.data.find((x: { key: string }) => x.key === 'super_admin');
    await http(app).get('/api/v1/roles').set(auth(baA)).expect(403);
    await http(app)
      .post(`/api/v1/staff/${baAId}/roles`)
      .set(auth(baA))
      .send({ roleId: saRole.id, branchId: null })
      .expect(403);
  });
  it('students list: course + active/inactive filters', async () => {
    const act = await http(app).get('/api/v1/students?status=active').set(auth(saA)).expect(200);
    expect(act.body.data.map((x: { fullName: string }) => x.fullName)).toEqual(['Report Student']);
    const ina = await http(app).get('/api/v1/students?status=inactive').set(auth(saA)).expect(200);
    expect(ina.body.data.map((x: { fullName: string }) => x.fullName)).toEqual(['Other Branch']);
    const ac = (await http(app).get('/api/v1/reports/academic').set(auth(saA)).expect(200)).body
      .data;
    const byCourse = await http(app)
      .get(`/api/v1/students?courseId=${ac.courses[0].id}`)
      .set(auth(saA))
      .expect(200);
    expect(byCourse.body.meta.total).toBe(1);
    await http(app).get('/api/v1/students?status=gone').set(auth(saA)).expect(400);
  });
});
