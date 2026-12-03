import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, TEST_PASSWORD, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });

describe('Developer console: admin logins, delete without OTP, Trash recover (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let dev: Tokens, sa: Tokens;
  let devId: string, saId: string, baId: string, saEmail: string, baEmail: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'deva');
    B = await createWorld(prisma, 'devb');
    const d = await createUser(prisma, A, 'developer');
    const s = await createUser(prisma, A, 'super_admin');
    const b = await createUser(prisma, A, 'branch_admin', A.branchA);
    devId = d.id;
    saId = s.id;
    baId = b.id;
    saEmail = s.email;
    baEmail = b.email;
    dev = await login(app, A, d);
    sa = await login(app, A, s);
    await createUser(prisma, B, 'super_admin');
  });

  afterAll(async () => {
    await app.close();
  });

  it('only developer can open the console (Super Admin gets 403)', async () => {
    await http(app).get('/api/v1/developer/admins').set(auth(sa)).expect(403);
    const r = await http(app).get('/api/v1/developer/admins').set(auth(dev)).expect(200);
    const ids = (r.body.data as { id: string }[]).map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining([saId, baId]));
    expect(ids).not.toContain(devId); // developer khud list mein nahi
    expect(ids).toHaveLength(2); // doosre institute ka admin nahi dikhta
  });

  it('changes Super Admin login email and sets a generated password', async () => {
    const newEmail = `new-sa-${Date.now()}@${A.slug}.test`;
    await http(app).patch(`/api/v1/developer/admins/${saId}`).set(auth(dev)).send({ email: newEmail.toUpperCase() }).expect(200);
    const p = await http(app).post(`/api/v1/developer/admins/${saId}/password`).set(auth(dev)).send({}).expect(200);
    expect(p.body.data.generated).toBe(true);
    const pw = p.body.data.password as string;
    // purana session band
    await http(app).get('/api/v1/auth/me').set(auth(sa)).expect(401);
    // purana email + purana password nahi chalta, naya chalta hai
    await http(app).post('/api/v1/auth/login').send({ instituteSlug: A.slug, identifier: saEmail, password: TEST_PASSWORD }).expect(401);
    sa = await login(app, A, { id: saId, email: newEmail, password: pw });
    saEmail = newEmail;
  });

  it('rejects weak manual password and duplicate email', async () => {
    await http(app).post(`/api/v1/developer/admins/${baId}/password`).set(auth(dev)).send({ password: 'short' }).expect(422);
    await http(app).patch(`/api/v1/developer/admins/${baId}`).set(auth(dev)).send({ email: saEmail }).expect(409);
    await http(app).post(`/api/v1/developer/admins/${baId}/password`).set(auth(dev)).send({ password: 'BranchPass2026' }).expect(200);
    baEmail = baEmail.toLowerCase();
  });

  it('deletes admin without OTP, login stops, then restores with roles', async () => {
    await http(app).delete(`/api/v1/developer/admins/${saId}`).set(auth(dev)).expect(204);
    await http(app).get('/api/v1/auth/me').set(auth(sa)).expect(401);
    const list = await http(app).get('/api/v1/developer/admins').set(auth(dev)).expect(200);
    expect((list.body.data as { id: string; deletedAt: string | null }[]).find((x) => x.id === saId)?.deletedAt).toBeTruthy();
    // Trash wale ka password nahi badal sakte
    await http(app).post(`/api/v1/developer/admins/${saId}/password`).set(auth(dev)).send({}).expect(409);

    const r = await http(app).post(`/api/v1/developer/admins/${saId}/restore`).set(auth(dev)).expect(200);
    expect(r.body.data.admin.roles[0].key).toBe('super_admin');
    const p = await http(app).post(`/api/v1/developer/admins/${saId}/password`).set(auth(dev)).send({ password: 'SuperPass2026' }).expect(200);
    sa = await login(app, A, { id: saId, email: saEmail, password: p.body.data.password });
    await http(app).get('/api/v1/branches').set(auth(sa)).expect(200);
  });

  it('recovers an admin deleted earlier from the Staff page (roles + email from audit)', async () => {
    const t = await createUser(prisma, A, 'branch_admin', A.branchB);
    // Staff page jaisa delete: roles hata, email null
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: t.id }, data: { deletedAt: new Date(), status: 'blocked', email: null } });
      await tx.userRole.deleteMany({ where: { userId: t.id } });
      await tx.auditLog.create({
        data: {
          instituteId: A.instituteId,
          action: 'user.deleted',
          entityType: 'user',
          entityId: t.id,
          beforeValue: { email: t.email, phone: null, fullName: 'Old BA', roles: [{ key: 'branch_admin', branchId: A.branchB }] },
        },
      });
    });
    const list = await http(app).get('/api/v1/developer/admins').set(auth(dev)).expect(200);
    const row = (list.body.data as { id: string; fromSnapshot: boolean; email: string }[]).find((x) => x.id === t.id);
    expect(row?.fromSnapshot).toBe(true);
    expect(row?.email).toBe(t.email);
    await http(app).post(`/api/v1/developer/admins/${t.id}/restore`).set(auth(dev)).expect(200);
    await login(app, A, t); // password wahi, email wapas, role wapas
  });

  it('branch: delete without OTP blocks its admin, restore brings everything back', async () => {
    const ba = await login(app, A, { id: baId, email: baEmail, password: 'BranchPass2026' });
    await http(app).get('/api/v1/branches').set(auth(ba)).expect(200);
    await http(app).delete(`/api/v1/developer/branches/${A.branchA}`).set(auth(dev)).expect(204);
    // deleted branch ka role kuch permission nahi deta
    await http(app).get('/api/v1/branches').set(auth(ba)).expect(403);
    await http(app).post(`/api/v1/developer/branches/${A.branchA}/restore`).set(auth(dev)).expect(204);
    await http(app).get('/api/v1/branches').set(auth(ba)).expect(200);
  });

  it('purge only from Trash, needs DELETE, and is final', async () => {
    await http(app).post(`/api/v1/developer/admins/${baId}/purge`).set(auth(dev)).send({ confirm: 'DELETE' }).expect(409);
    await http(app).delete(`/api/v1/developer/admins/${baId}`).set(auth(dev)).expect(204);
    await http(app).post(`/api/v1/developer/admins/${baId}/purge`).set(auth(dev)).send({ confirm: 'yes' }).expect(400);
    await http(app).post(`/api/v1/developer/admins/${baId}/purge`).set(auth(dev)).send({ confirm: 'DELETE' }).expect(204);
    await http(app).post(`/api/v1/developer/admins/${baId}/restore`).set(auth(dev)).expect(404);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: baId } });
    expect(u.email).toBeNull();

    await http(app).delete(`/api/v1/developer/branches/${A.branchB}`).set(auth(dev)).expect(204);
    await http(app).post(`/api/v1/developer/branches/${A.branchB}/purge`).set(auth(dev)).send({ confirm: 'DELETE' }).expect(204);
    const br = await http(app).get('/api/v1/developer/branches').set(auth(dev)).expect(200);
    expect((br.body.data as { id: string }[]).map((x) => x.id)).not.toContain(A.branchB);
  });

  it('Super Admin cannot see, assign or block the developer role', async () => {
    const roles = await http(app).get('/api/v1/roles').set(auth(sa)).expect(200);
    const dRole = await prisma.role.findFirstOrThrow({ where: { instituteId: null, key: 'developer' } });
    expect((roles.body.data as { key: string }[]).map((r) => r.key)).not.toContain('developer');
    const perms = await http(app).get('/api/v1/permissions').set(auth(sa)).expect(200);
    expect(JSON.stringify(perms.body)).not.toContain('developer.console');
    await http(app).patch(`/api/v1/users/${devId}/status`).set(auth(sa)).send({ status: 'blocked' }).expect(403);
    const t = await createUser(prisma, A, 'trainer', A.branchA);
    await prisma.staffProfile.create({
      data: { userId: t.id, instituteId: A.instituteId, staffType: 'trainer', fullName: 'T', employeeCode: `E${Date.now()}` },
    });
    const r = await http(app).post(`/api/v1/staff/${t.id}/roles`).set(auth(sa)).send({ roleId: dRole.id });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(await prisma.userRole.count({ where: { userId: t.id, roleId: dRole.id } })).toBe(0);
  });

  it('cannot target itself or another institute, and logs every action', async () => {
    await http(app).post(`/api/v1/developer/admins/${devId}/password`).set(auth(dev)).send({}).expect(403);
    await http(app).delete(`/api/v1/developer/branches/${B.branchA}`).set(auth(dev)).expect(404);
    const log = await http(app).get('/api/v1/developer/activity').set(auth(dev)).expect(200);
    const actions = (log.body.data as { action: string }[]).map((x) => x.action);
    expect(actions).toEqual(
      expect.arrayContaining(['developer.admin.login_changed', 'developer.admin.password_set', 'developer.admin.deleted', 'developer.admin.restored', 'developer.admin.purged', 'developer.branch.deleted', 'developer.branch.restored', 'developer.branch.purged']),
    );
    expect(JSON.stringify(log.body)).not.toMatch(/SuperPass2026|BranchPass2026/);
  });

  it('creates a new Super Admin who can log in; duplicates, weak passwords and non-developers are refused', async () => {
    const email = `owner-${Date.now()}@${A.slug}.test`;
    await http(app).post('/api/v1/developer/admins').set(auth(sa)).send({ email }).expect(403);
    await http(app).post('/api/v1/developer/admins').set(auth(dev)).send({ email, password: 'short' }).expect(422);
    const r = await http(app).post('/api/v1/developer/admins').set(auth(dev)).send({ email: email.toUpperCase() }).expect(201);
    expect(r.body.data).toMatchObject({ email, generated: true });
    const created = await prisma.user.findFirstOrThrow({ where: { instituteId: A.instituteId, email } });
    const t = await login(app, A, { id: created.id, email, password: r.body.data.password as string });
    await http(app).get('/api/v1/branches').set(auth(t)).expect(200);
    const list = await http(app).get('/api/v1/developer/admins').set(auth(dev)).expect(200);
    const row = (list.body.data as { id: string; roles: { key: string; branch: unknown }[] }[]).find((x) => x.id === created.id);
    expect(row?.roles).toEqual([{ key: 'super_admin', branch: null }]);
    await http(app).post('/api/v1/developer/admins').set(auth(dev)).send({ email }).expect(409);
    const log = await http(app).get('/api/v1/developer/activity').set(auth(dev)).expect(200);
    expect((log.body.data as { action: string }[]).map((x) => x.action)).toContain('developer.admin.created');
    expect(JSON.stringify(log.body)).not.toContain(r.body.data.password as string);
  });
});
