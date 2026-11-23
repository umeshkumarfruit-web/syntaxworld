import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AccessContext } from '../src/access/access-context';
import { PrismaService } from '../src/database/prisma.service';
import { StaffService } from '../src/staff/staff.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };

describe('Institute, branches, staff & roles - tenant and branch isolation (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World; // Institute A (branchA, branchB)
  let B: World; // Institute B - doosra tenant
  let saA: Tokens, baA: Tokens, trA: Tokens, stA: Tokens, saB: Tokens;
  let saAId: string;
  let trainerInBranchB: string;
  const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'orga');
    B = await createWorld(prisma, 'orgb');
    const saUser = await createUser(prisma, A, 'super_admin');
    saAId = saUser.id;
    saA = await login(app, A, saUser);
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    trA = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    stA = await login(app, A, await createUser(prisma, A, 'student'));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));

    // Institute A, branch B mein ek trainer (Branch Admin of A-branchA ke scope se bahar)
    const res = await http(app)
      .post('/api/v1/staff')
      .set(auth(saA))
      .send({
        fullName: 'Trainer B',
        email: `tb-${Date.now()}@a.test`,
        staffType: 'trainer',
        branchId: A.branchB,
      })
      .expect(201);
    trainerInBranchB = res.body.data.staff.id;
  });

  afterAll(async () => {
    await app.close();
  });

  // ------------------------------------------------------------ institute
  describe('institute', () => {
    it('SA and BA read their OWN institute; trainer and student cannot', async () => {
      const a = await http(app).get('/api/v1/institute').set(auth(saA)).expect(200);
      expect(a.body.data.id).toBe(A.instituteId);
      expect(a.body.data.settings.branchAdminMaxDiscountPct).toBe('20');
      const b = await http(app).get('/api/v1/institute').set(auth(saB)).expect(200);
      expect(b.body.data.id).toBe(B.instituteId);
      await http(app).get('/api/v1/institute').set(auth(baA)).expect(200);
      await http(app).get('/api/v1/institute').set(auth(trA)).expect(403);
      await http(app).get('/api/v1/institute').set(auth(stA)).expect(403);
    });

    it('only SA updates settings + branding; change is audited; Institute B untouched', async () => {
      await http(app)
        .patch('/api/v1/institute/settings')
        .set(auth(baA))
        .send({ branchAdminMaxDiscountPct: 50 })
        .expect(403);
      await http(app)
        .patch('/api/v1/institute/settings')
        .set(auth(saA))
        .send({ timezone: 'not a timezone' })
        .expect(400);
      const res = await http(app)
        .patch('/api/v1/institute/settings')
        .set(auth(saA))
        .send({ branchAdminMaxDiscountPct: 15, branding: { primaryColor: '#5B5BF0' } })
        .expect(200);
      expect(res.body.data.settings.branchAdminMaxDiscountPct).toBe('15');
      expect(res.body.data.settings.branding).toEqual({ primaryColor: '#5B5BF0' });

      const b = await http(app).get('/api/v1/institute').set(auth(saB)).expect(200);
      expect(b.body.data.settings.branchAdminMaxDiscountPct).toBe('20');
      expect(
        await prisma.auditLog.count({
          where: { instituteId: A.instituteId, action: 'institute.settings_updated' },
        }),
      ).toBe(1);
    });

    it('client cannot smuggle another institute id in the body', async () => {
      await http(app)
        .patch('/api/v1/institute/settings')
        .set(auth(saA))
        .send({ instituteId: B.instituteId, receiptFooter: 'x' })
        .expect(400);
    });
  });

  // ------------------------------------------------------------- branches
  describe('branches', () => {
    it('SA sees all branches of own institute; BA and trainer only their own', async () => {
      const sa = await http(app).get('/api/v1/branches').set(auth(saA)).expect(200);
      const saIds = sa.body.data.map((b: { id: string }) => b.id);
      expect(saIds).toEqual(expect.arrayContaining([A.branchA, A.branchB]));
      expect(saIds).not.toContain(B.branchA);

      const ba = await http(app).get('/api/v1/branches').set(auth(baA)).expect(200);
      expect(ba.body.data.map((b: { id: string }) => b.id)).toEqual([A.branchA]);
      expect(ba.body.meta.total).toBe(1);
      const tr = await http(app).get('/api/v1/branches').set(auth(trA)).expect(200);
      expect(tr.body.data.map((b: { id: string }) => b.id)).toEqual([A.branchA]);
      await http(app).get('/api/v1/branches').set(auth(stA)).expect(403);
    });

    it('BA cannot read another branch (404); SA cannot read another institute branch (404)', async () => {
      await http(app).get(`/api/v1/branches/${A.branchA}`).set(auth(baA)).expect(200);
      await http(app).get(`/api/v1/branches/${A.branchB}`).set(auth(baA)).expect(404);
      await http(app).get(`/api/v1/branches/${B.branchA}`).set(auth(baA)).expect(404);
      const r = await http(app).get(`/api/v1/branches/${B.branchA}`).set(auth(saA)).expect(404);
      expect(r.body.error.code).toBe('NOT_FOUND');
      await http(app).get('/api/v1/branches/not-a-uuid').set(auth(saA)).expect(400);
    });

    it('only SA creates branches; duplicate code -> 409; bad code -> 400', async () => {
      const body = {
        code: 'br9',
        name: 'Laxmi Nagar',
        latitude: 28.6304,
        longitude: 77.2177,
        geofenceRadiusM: 100,
      };
      await http(app).post('/api/v1/branches').set(auth(baA)).send(body).expect(403);
      const res = await http(app).post('/api/v1/branches').set(auth(saA)).send(body).expect(201);
      expect(res.body.data).toMatchObject({ code: 'BR9', latitude: '28.6304', isActive: true });
      const dup = await http(app).post('/api/v1/branches').set(auth(saA)).send(body).expect(409);
      expect(dup.body.error.code).toBe('BRANCH_CODE_TAKEN');
      // Same code in ANOTHER institute is fine (codes are unique per institute)
      await http(app).post('/api/v1/branches').set(auth(saB)).send(body).expect(201);
      await http(app)
        .post('/api/v1/branches')
        .set(auth(saA))
        .send({ ...body, code: 'bad code!' })
        .expect(400);
    });

    it('pagination: pageSize respected, max 100', async () => {
      const r = await http(app)
        .get('/api/v1/branches?page=1&pageSize=1')
        .set(auth(saA))
        .expect(200);
      expect(r.body.data).toHaveLength(1);
      expect(r.body.meta).toMatchObject({ page: 1, pageSize: 1 });
      expect(r.body.meta.total).toBeGreaterThanOrEqual(3);
      await http(app).get('/api/v1/branches?pageSize=500').set(auth(saA)).expect(400);
    });

    it('delete: blocked while a batch is running (409), allowed when free (204, then 404)', async () => {
      const created = await http(app)
        .post('/api/v1/branches')
        .set(auth(saA))
        .send({ code: 'DEL1', name: 'Temp' })
        .expect(201);
      const id = created.body.data.id as string;
      const batch = await prisma.batch.create({
        data: {
          instituteId: A.instituteId,
          branchId: id,
          code: 'X1',
          name: 'Running',
          startDate: new Date(),
          status: 'running',
        },
      });
      const busy = await http(app).delete(`/api/v1/branches/${id}`).set(auth(saA)).expect(409);
      expect(busy.body.error.code).toBe('BRANCH_IN_USE');
      await prisma.batch.update({ where: { id: batch.id }, data: { status: 'completed' } });
      await http(app).delete(`/api/v1/branches/${id}`).set(auth(baA)).expect(403);
      await http(app).delete(`/api/v1/branches/${id}`).set(auth(saA)).expect(204);
      await http(app).get(`/api/v1/branches/${id}`).set(auth(saA)).expect(404);
    });
  });

  // ---------------------------------------------------------------- staff
  describe('staff', () => {
    it('SA creates a Branch Admin: temporary password shown once, works for login, no hash in response', async () => {
      const email = `newba-${Date.now()}@a.test`;
      const res = await http(app)
        .post('/api/v1/staff')
        .set(auth(saA))
        .send({
          fullName: 'New BA',
          email,
          staffType: 'branch_admin',
          branchId: A.branchA,
          monthlySalary: 30000,
        })
        .expect(201);
      const { staff, temporaryPassword } = res.body.data;
      expect(staff.employeeCode).toMatch(/^EMP-\d{4}-\d{5}$/);
      expect(staff.monthlySalary).toBe('30000');
      expect(staff.roles[0]).toMatchObject({ key: 'branch_admin', branchId: A.branchA });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$argon2/);
      await login(app, A, { id: staff.id, email, password: temporaryPassword });
      const dup = await http(app)
        .post('/api/v1/staff')
        .set(auth(saA))
        .send({ fullName: 'Dup', email, staffType: 'trainer', branchId: A.branchA })
        .expect(409);
      expect(dup.body.error.code).toBe('ACCOUNT_EXISTS');
    });

    it('BA creates trainers only in own branch; cannot create Branch Admins or set salary', async () => {
      const base = { fullName: 'Trainer T', staffType: 'trainer' };
      await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({ ...base, email: `t1-${Date.now()}@a.test`, branchId: A.branchA })
        .expect(201);
      const other = await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({ ...base, email: `t2-${Date.now()}@a.test`, branchId: A.branchB })
        .expect(403);
      expect(other.body.error.code).toBe('BRANCH_SCOPE_DENIED');
      await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({ ...base, email: `t3-${Date.now()}@a.test`, branchId: B.branchA })
        .expect(404);
      await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({
          ...base,
          staffType: 'branch_admin',
          email: `t4-${Date.now()}@a.test`,
          branchId: A.branchA,
        })
        .expect(403);
      await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({ ...base, email: `t5-${Date.now()}@a.test`, branchId: A.branchA, monthlySalary: 1 })
        .expect(403);
      await http(app)
        .post('/api/v1/staff')
        .set(auth(trA))
        .send({ ...base, email: `t6-${Date.now()}@a.test`, branchId: A.branchA })
        .expect(403);
    });

    it('BA lists only own-branch staff and cannot open staff of another branch / institute', async () => {
      const list = await http(app).get('/api/v1/staff?pageSize=100').set(auth(baA)).expect(200);
      const ids = list.body.data.map((s: { id: string }) => s.id);
      expect(ids).not.toContain(trainerInBranchB);
      for (const s of list.body.data as { roles: { branchId: string }[] }[]) {
        expect(s.roles.some((r) => r.branchId === A.branchA)).toBe(true);
      }
      await http(app).get(`/api/v1/staff/${trainerInBranchB}`).set(auth(baA)).expect(404);
      await http(app).get(`/api/v1/staff?branchId=${A.branchB}`).set(auth(baA)).expect(403);
      await http(app).get(`/api/v1/staff/${trainerInBranchB}`).set(auth(saA)).expect(200);
      await http(app).get(`/api/v1/staff/${trainerInBranchB}`).set(auth(saB)).expect(404);
      const sb = await http(app).get('/api/v1/staff?pageSize=100').set(auth(saB)).expect(200);
      expect(sb.body.data.map((s: { id: string }) => s.id)).not.toContain(trainerInBranchB);
    });

    it('blocking a trainer ends their sessions; BA cannot block admins or themselves', async () => {
      const email = `blk-${Date.now()}@a.test`;
      const created = await http(app)
        .post('/api/v1/staff')
        .set(auth(baA))
        .send({ fullName: 'Blockme', email, staffType: 'trainer', branchId: A.branchA })
        .expect(201);
      const { staff, temporaryPassword } = created.body.data;
      const t = await login(app, A, { id: staff.id, email, password: temporaryPassword });
      await http(app).get('/api/v1/auth/me').set(auth(t)).expect(200);

      const res = await http(app)
        .patch(`/api/v1/staff/${staff.id}/status`)
        .set(auth(baA))
        .send({ status: 'blocked', reason: 'test' })
        .expect(200);
      expect(res.body.data.status).toBe('blocked');
      await http(app).get('/api/v1/auth/me').set(auth(t)).expect(401);
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: A.slug, identifier: email, password: temporaryPassword })
        .expect(401);

      await http(app)
        .patch(`/api/v1/staff/${staff.id}/status`)
        .set(auth(baA))
        .send({ status: 'active' })
        .expect(200);
      await login(app, A, { id: staff.id, email, password: temporaryPassword });

      // BA cannot block another Branch Admin
      const ba2 = await createUser(prisma, A, 'branch_admin', A.branchA);
      await prisma.staffProfile.create({
        data: {
          userId: ba2.id,
          instituteId: A.instituteId,
          employeeCode: `EMP-T-${Date.now()}`,
          fullName: 'BA2',
          staffType: 'branch_admin',
        },
      });
      await http(app)
        .patch(`/api/v1/staff/${ba2.id}/status`)
        .set(auth(baA))
        .send({ status: 'blocked' })
        .expect(403);
    });
  });

  // ---------------------------------------------------------------- roles
  describe('roles', () => {
    let roles: Record<string, string>;

    beforeAll(async () => {
      const res = await http(app).get('/api/v1/roles').set(auth(saA)).expect(200);
      roles = Object.fromEntries(
        res.body.data.map((r: { key: string; id: string }) => [r.key, r.id]),
      );
    });

    it('role & permission lists are SA-only', async () => {
      expect(Object.keys(roles).sort()).toEqual([
        'accountant',
        'branch_admin',
        'student',
        'super_admin',
        'trainer',
      ]);
      const perms = await http(app).get('/api/v1/permissions').set(auth(saA)).expect(200);
      expect(perms.body.data).toHaveLength(90); // +6 Phase 8 LMS, +3 Phase 9 gateway permissions
      await http(app).get('/api/v1/roles').set(auth(baA)).expect(403);
      await http(app).get('/api/v1/permissions').set(auth(trA)).expect(403);
    });

    it('SA assigns a branch role; duplicates and invalid scopes rejected', async () => {
      const url = `/api/v1/staff/${trainerInBranchB}/roles`;
      const ok = await http(app)
        .post(url)
        .set(auth(saA))
        .send({ roleId: roles.trainer, branchId: A.branchA })
        .expect(201);
      expect(ok.body.data).toMatchObject({ role: 'trainer', branchId: A.branchA });
      await http(app)
        .post(url)
        .set(auth(saA))
        .send({ roleId: roles.trainer, branchId: A.branchA })
        .expect(409);
      await http(app).post(url).set(auth(saA)).send({ roleId: roles.trainer }).expect(422);
      await http(app)
        .post(url)
        .set(auth(saA))
        .send({ roleId: roles.super_admin, branchId: A.branchA })
        .expect(422);
      await http(app)
        .post(url)
        .set(auth(saA))
        .send({ roleId: roles.student, branchId: A.branchA })
        .expect(422);
      await http(app)
        .post(url)
        .set(auth(saA))
        .send({ roleId: roles.trainer, branchId: B.branchA })
        .expect(404);
    });

    it('nobody can raise their own privileges', async () => {
      // SA khud ko
      await http(app)
        .post(`/api/v1/staff/${saAId}/roles`)
        .set(auth(saA))
        .send({ roleId: roles.branch_admin, branchId: A.branchB })
        .expect(403);
      // BA ke paas roles.assign hi nahi
      const me = await http(app).get('/api/v1/auth/me').set(auth(baA)).expect(200);
      await http(app)
        .post(`/api/v1/staff/${me.body.data.user.id}/roles`)
        .set(auth(baA))
        .send({ roleId: roles.super_admin, branchId: null })
        .expect(403);
      // Client ka bheja role/permission login par kuch nahi karta
      await http(app)
        .post('/api/v1/auth/login')
        .send({
          instituteSlug: A.slug,
          identifier: 'x@y.test',
          password: 'x',
          roles: ['super_admin'],
        })
        .expect(400);
    });

    it('SA of Institute B cannot touch users of Institute A', async () => {
      await http(app)
        .post(`/api/v1/staff/${trainerInBranchB}/roles`)
        .set(auth(saB))
        .send({ roleId: roles.trainer, branchId: B.branchA })
        .expect(404);
      await http(app)
        .patch(`/api/v1/staff/${trainerInBranchB}/status`)
        .set(auth(saB))
        .send({ status: 'blocked' })
        .expect(404);
    });

    it('removing roles: the last Super Admin is protected', async () => {
      // Doosra SA banao aur hatao - allowed (saA bachta hai)
      const sa2 = await createUser(prisma, A, 'super_admin');
      const ur = await prisma.userRole.findFirstOrThrow({ where: { userId: sa2.id } });
      await http(app).delete(`/api/v1/staff/${sa2.id}/roles/${ur.id}`).set(auth(saA)).expect(204);

      // Defence in depth: roles.assign wala koi bhi (future custom role) aakhri SA nahi hata sakta
      const saUr = await prisma.userRole.findFirstOrThrow({ where: { userId: saAId } });
      const ctx: AccessContext = {
        userId: '00000000-0000-7000-8000-000000000000',
        instituteId: A.instituteId,
        sessionId: 'x',
        roles: [],
        permissions: new Set(['roles.assign']),
        branchScope: 'all',
      };
      await expect(app.get(StaffService).removeRole(ctx, saAId, saUr.id)).rejects.toMatchObject({
        code: 'LAST_SUPER_ADMIN',
      });
      expect(await prisma.userRole.count({ where: { id: saUr.id } })).toBe(1);
    });

    it('role changes are audited without secrets', async () => {
      const logs = await prisma.auditLog.findMany({
        where: {
          instituteId: A.instituteId,
          action: { in: ['role.assigned', 'role.removed', 'staff.created'] },
        },
      });
      expect(logs.length).toBeGreaterThanOrEqual(3);
      expect(
        JSON.stringify(logs, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
      ).not.toMatch(/password|\$argon2/i);
    });
  });
});
