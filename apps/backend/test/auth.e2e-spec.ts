import { Controller, Get } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AuthService, MAX_FAILED_LOGINS, MAX_FAILED_LOGINS_ACCOUNT } from '../src/auth/auth.service';
import { JWT_AUDIENCE, JWT_ISSUER } from '../src/auth/token.service';
import { Public, RequirePermissions } from '../src/common/decorators';
import { PrismaService } from '../src/database/prisma.service';
import {
  createTestApp,
  createUser,
  createWorld,
  http,
  login,
  TEST_PASSWORD,
  type World,
} from './fixtures';

/** Sirf test ke liye routes: permission guard aur default-deny ko jaanchne ke liye */
@Controller('__probe')
class ProbeController {
  @RequirePermissions('payments.void')
  @Get('void')
  void() {
    return { data: 'ok' };
  }

  @RequirePermissions('fees.collect')
  @Get('collect')
  collect() {
    return { data: 'ok' };
  }

  @Get('undeclared')
  undeclared() {
    return { data: 'should never be reachable' };
  }

  @Public()
  @Get('public')
  open() {
    return { data: 'ok' };
  }
}

describe('Auth (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let world: World;
  const ME = '/api/v1/auth/me';
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    app = await createTestApp([ProbeController]);
    prisma = app.get(PrismaService);
    world = await createWorld(prisma, 'auth');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('login', () => {
    it('valid credentials -> token pair; /me shows roles, scope and permissions', async () => {
      const sa = await createUser(prisma, world, 'super_admin');
      const res = await http(app)
        .post('/api/v1/auth/login')
        .send({
          instituteSlug: world.slug,
          identifier: sa.email.toUpperCase(),
          password: sa.password,
        })
        .expect(200);
      expect(res.body.data).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(typeof res.body.data.refreshToken).toBe('string');

      const me = await http(app).get(ME).set(bearer(res.body.data.accessToken)).expect(200);
      expect(me.body.data.user.email).toBe(sa.email);
      expect(me.body.data.branchScope).toBe('all');
      expect(me.body.data.roles[0].key).toBe('super_admin');
      expect(me.body.data.permissions).toContain('payments.void');
      expect(JSON.stringify(me.body)).not.toMatch(/passwordHash|password_hash|\$argon2/);
    });

    it('wrong password, unknown user and unknown institute all give the SAME generic error', async () => {
      const u = await createUser(prisma, world, 'trainer', world.branchA);
      const attempts = [
        { instituteSlug: world.slug, identifier: u.email, password: 'Wrong-pass-123' },
        {
          instituteSlug: world.slug,
          identifier: 'nobody@nowhere.test',
          password: 'Wrong-pass-123',
        },
        { instituteSlug: 'no-such-institute', identifier: u.email, password: TEST_PASSWORD },
      ];
      for (const body of attempts) {
        const res = await http(app).post('/api/v1/auth/login').send(body).expect(401);
        expect(res.body.error).toMatchObject({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid login details',
        });
      }
    });

    it('missing fields -> 400 VALIDATION_FAILED with details; unexpected fields rejected', async () => {
      const res = await http(app).post('/api/v1/auth/login').send({ identifier: 'x' }).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.length).toBeGreaterThan(0);
      expect(res.body.error.requestId).toMatch(/^req_/);

      const extra = await http(app)
        .post('/api/v1/auth/login')
        .send({
          instituteSlug: world.slug,
          identifier: 'a@b.test',
          password: 'x',
          role: 'super_admin',
        })
        .expect(400);
      expect(JSON.stringify(extra.body.error.details)).toMatch(/role should not exist/);
    });

    it('blocked user cannot log in', async () => {
      const u = await createUser(prisma, world, 'student');
      await prisma.user.update({ where: { id: u.id }, data: { status: 'blocked' } });
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: world.slug, identifier: u.email, password: u.password })
        .expect(401);
    });

    it(`locks the account after ${MAX_FAILED_LOGINS} wrong passwords (even correct password then fails)`, async () => {
      const u = await createUser(prisma, world, 'student');
      const auth = app.get(AuthService);
      const dto = { instituteSlug: world.slug, identifier: u.email, password: 'Wrong-pass-123' };
      for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
        await expect(auth.login(dto, {})).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      }
      // Lock sirf isi IP ke liye (account poora lock nahi - koi bahar se DoS na kar sake)
      const row = await prisma.loginFailure.findFirstOrThrow({ where: { userId: u.id } });
      expect(row.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
      const user = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(user.lockedUntil).toBeNull();
      await expect(auth.login({ ...dto, password: u.password }, {})).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
      });
      const failed = await prisma.activityLog.count({
        where: { userId: u.id, event: { startsWith: 'failed_login' } },
      });
      expect(failed).toBe(MAX_FAILED_LOGINS + 1);
      // Doosre IP se sahi password chalta hai
      await expect(
        auth.login({ ...dto, password: u.password }, { ip: '203.0.113.9' }),
      ).resolves.toHaveProperty('accessToken');
    });

    it(`locks the whole account after ${MAX_FAILED_LOGINS_ACCOUNT} wrong passwords from many IPs`, async () => {
      const u = await createUser(prisma, world, 'student');
      const auth = app.get(AuthService);
      const dto = { instituteSlug: world.slug, identifier: u.email, password: 'Wrong-pass-123' };
      for (let i = 0; i < MAX_FAILED_LOGINS_ACCOUNT; i++) {
        await expect(auth.login(dto, { ip: `198.51.100.${i}` })).rejects.toMatchObject({
          code: 'INVALID_CREDENTIALS',
        });
      }
      const user = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(user.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
      await expect(
        auth.login({ ...dto, password: u.password }, { ip: '203.0.113.10' }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    });

    it('rate limits login: 6th attempt in a minute for one identifier -> 429', async () => {
      const u = await createUser(prisma, world, 'student');
      const body = { instituteSlug: world.slug, identifier: u.email, password: 'Wrong-pass-123' };
      for (let i = 0; i < 5; i++) await http(app).post('/api/v1/auth/login').send(body).expect(401);
      const res = await http(app).post('/api/v1/auth/login').send(body).expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
    });
  });

  describe('access token', () => {
    it('missing / garbage / wrong-secret / wrong-audience tokens -> 401', async () => {
      await http(app).get(ME).expect(401);
      await http(app).get(ME).set(bearer('not.a.jwt')).expect(401);
      const jwt = app.get(JwtService);
      const forged = await jwt.signAsync(
        { inst: world.instituteId, sid: 'x', typ: 'access' },
        { secret: 'x'.repeat(48), subject: 'x', issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
      );
      await http(app).get(ME).set(bearer(forged)).expect(401);
    });

    it('expired token -> 401 TOKEN_EXPIRED', async () => {
      const u = await createUser(prisma, world, 'student');
      const { accessToken } = await login(app, world, u);
      const claims = app
        .get(JwtService)
        .decode<{ inst: string; sid: string; sub: string }>(accessToken);
      const expired = await app.get(JwtService).signAsync(
        {
          inst: claims.inst,
          sid: claims.sid,
          typ: 'access',
          exp: Math.floor(Date.now() / 1000) - 60,
        },
        {
          secret: process.env.JWT_ACCESS_SECRET,
          subject: claims.sub,
          issuer: JWT_ISSUER,
          audience: JWT_AUDIENCE,
        },
      );
      const res = await http(app).get(ME).set(bearer(expired)).expect(401);
      expect(res.body.error.code).toBe('TOKEN_EXPIRED');
    });

    it('role/permission change applies immediately (permissions not stored in token)', async () => {
      const u = await createUser(prisma, world, 'branch_admin', world.branchA);
      const { accessToken } = await login(app, world, u);
      await http(app).get('/api/v1/__probe/collect').set(bearer(accessToken)).expect(200);
      await prisma.userRole.deleteMany({ where: { userId: u.id } });
      await http(app).get('/api/v1/__probe/collect').set(bearer(accessToken)).expect(403);
    });
  });

  describe('refresh token rotation', () => {
    it('rotates: new pair works, refresh token is single-use', async () => {
      const u = await createUser(prisma, world, 'trainer', world.branchA);
      const first = await login(app, world, u);
      const r1 = await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(200);
      expect(r1.body.data.refreshToken).not.toBe(first.refreshToken);
      await http(app).get(ME).set(bearer(r1.body.data.accessToken)).expect(200);
      const r2 = await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: r1.body.data.refreshToken })
        .expect(200);
      await http(app).get(ME).set(bearer(r2.body.data.accessToken)).expect(200);
    });

    it('reuse of an old refresh token revokes the whole session', async () => {
      const u = await createUser(prisma, world, 'student');
      const first = await login(app, world, u);
      const r1 = await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(200);

      // chor purana token use karta hai
      const reuse = await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: first.refreshToken })
        .expect(401);
      expect(reuse.body.error.code).toBe('TOKEN_REUSED');

      // asli user ka naya token aur access token bhi ab band
      await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: r1.body.data.refreshToken })
        .expect(401);
      const me = await http(app).get(ME).set(bearer(r1.body.data.accessToken)).expect(401);
      expect(me.body.error.code).toBe('SESSION_REVOKED');
      expect(
        await prisma.activityLog.count({ where: { userId: u.id, event: 'token_reuse' } }),
      ).toBe(1);
    });

    it('unknown refresh token -> 401; refresh token is stored only as a hash', async () => {
      await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: 'x'.repeat(43) })
        .expect(401);
      const u = await createUser(prisma, world, 'student');
      const { refreshToken } = await login(app, world, u);
      const found = await prisma.refreshToken.count({ where: { tokenHash: refreshToken } });
      expect(found).toBe(0);
    });
  });

  describe('logout', () => {
    it('logout ends this session: access and refresh token both rejected', async () => {
      const u = await createUser(prisma, world, 'student');
      const t = await login(app, world, u);
      await http(app).post('/api/v1/auth/logout').set(bearer(t.accessToken)).expect(204);
      await http(app).get(ME).set(bearer(t.accessToken)).expect(401);
      await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: t.refreshToken })
        .expect(401);
    });

    it('one account, one phone: app login on a new phone logs the old phone out', async () => {
      const u = await createUser(prisma, world, 'student');
      const appLogin = (deviceUid: string) =>
        http(app)
          .post('/api/v1/auth/login')
          .send({
            instituteSlug: world.slug,
            identifier: u.email,
            password: u.password,
            loginAs: 'student',
            device: { deviceUid, platform: 'android' },
          })
          .expect(200)
          .then((r) => r.body.data as { accessToken: string; refreshToken: string });

      const web = await login(app, world, u); // web login (no device) is not affected
      const phone1 = await appLogin('phone-one-uid-0001');
      await http(app).get(ME).set(bearer(phone1.accessToken)).expect(200);

      const phone2 = await appLogin('phone-two-uid-0002');

      const me = await http(app).get(ME).set(bearer(phone1.accessToken)).expect(401);
      expect(me.body.error.code).toBe('SESSION_REPLACED');
      const rf = await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: phone1.refreshToken })
        .expect(401);
      expect(rf.body.error.code).toBe('SESSION_REPLACED');

      await http(app).get(ME).set(bearer(phone2.accessToken)).expect(200);
      await http(app).get(ME).set(bearer(web.accessToken)).expect(200);
      const audit = await prisma.auditLog.findFirst({
        where: { actorUserId: u.id, action: 'auth.login' },
        orderBy: { id: 'desc' },
      });
      expect(audit?.afterValue).toMatchObject({ replacedSessions: 1 });
    });

    it('logout-all ends every device', async () => {
      const u = await createUser(prisma, world, 'student');
      const phone = await login(app, world, u);
      const laptop = await login(app, world, u);
      const res = await http(app)
        .post('/api/v1/auth/logout-all')
        .set(bearer(phone.accessToken))
        .expect(200);
      expect(res.body.data.sessionsRevoked).toBe(2);
      await http(app).get(ME).set(bearer(laptop.accessToken)).expect(401);
    });

    it('sessions: list own, cannot revoke someone else’s session (404)', async () => {
      const a = await createUser(prisma, world, 'student');
      const b = await createUser(prisma, world, 'student');
      const ta = await login(app, world, a);
      const tb = await login(app, world, b);
      const list = await http(app)
        .get('/api/v1/me/sessions')
        .set(bearer(tb.accessToken))
        .expect(200);
      expect(list.body.data).toHaveLength(1);
      const bSession = list.body.data[0].id as string;
      await http(app)
        .delete(`/api/v1/me/sessions/${bSession}`)
        .set(bearer(ta.accessToken))
        .expect(404);
      await http(app).get(ME).set(bearer(tb.accessToken)).expect(200);
    });
  });

  describe('change password', () => {
    it('wrong current / weak new rejected; success logs out other devices', async () => {
      const u = await createUser(prisma, world, 'branch_admin', world.branchA);
      const current = await login(app, world, u);
      const other = await login(app, world, u);
      const url = '/api/v1/auth/change-password';

      const wrong = await http(app)
        .post(url)
        .set(bearer(current.accessToken))
        .send({ currentPassword: 'Nope-pass-123', newPassword: 'New-pass-2026x' })
        .expect(422);
      expect(wrong.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

      const weak = await http(app)
        .post(url)
        .set(bearer(current.accessToken))
        .send({ currentPassword: u.password, newPassword: 'onlyletters' })
        .expect(422);
      expect(weak.body.error.code).toBe('WEAK_PASSWORD');

      await http(app)
        .post(url)
        .set(bearer(current.accessToken))
        .send({ currentPassword: u.password, newPassword: 'New-pass-2026x' })
        .expect(204);
      await http(app).get(ME).set(bearer(current.accessToken)).expect(200);
      await http(app).get(ME).set(bearer(other.accessToken)).expect(401);
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: world.slug, identifier: u.email, password: u.password })
        .expect(401);
      await login(app, world, { ...u, password: 'New-pass-2026x' });
    });
  });

  describe('register + forgot password', () => {
    it('student self-registration -> student role only; duplicate -> 409; weak -> 422', async () => {
      const email = `self-${Date.now()}@${world.slug}.test`;
      const body = { instituteSlug: world.slug, email, password: 'Self-pass-2026' };
      const res = await http(app).post('/api/v1/auth/register').send(body).expect(201);
      expect(res.body.data.userId).toBeDefined();
      await http(app).post('/api/v1/auth/register').send(body).expect(409);
      await http(app)
        .post('/api/v1/auth/register')
        .send({ ...body, email: `weak-${email}`, password: 'abcdefghijk' })
        .expect(422);

      const t = await login(app, world, { id: '', email, password: 'Self-pass-2026' });
      const me = await http(app).get(ME).set(bearer(t.accessToken)).expect(200);
      expect(me.body.data.roles.map((r: { key: string }) => r.key)).toEqual(['student']);
      expect(me.body.data.permissions).not.toContain('fees.collect');
    });

    it('forgot-password gives the same answer for existing and unknown accounts', async () => {
      const u = await createUser(prisma, world, 'student');
      const a = await http(app)
        .post('/api/v1/auth/forgot-password')
        .send({ instituteSlug: world.slug, identifier: u.email })
        .expect(202);
      const b = await http(app)
        .post('/api/v1/auth/forgot-password')
        .send({ instituteSlug: world.slug, identifier: 'ghost@nowhere.test' })
        .expect(202);
      expect(a.body).toEqual(b.body);
    });
  });

  describe('permission guard', () => {
    it('Super Admin can void; Branch Admin and Student cannot (403)', async () => {
      const sa = await login(app, world, await createUser(prisma, world, 'super_admin'));
      const ba = await login(
        app,
        world,
        await createUser(prisma, world, 'branch_admin', world.branchA),
      );
      const st = await login(app, world, await createUser(prisma, world, 'student'));
      await http(app).get('/api/v1/__probe/void').set(bearer(sa.accessToken)).expect(200);
      const r = await http(app).get('/api/v1/__probe/void').set(bearer(ba.accessToken)).expect(403);
      expect(r.body.error.code).toBe('FORBIDDEN');
      await http(app).get('/api/v1/__probe/void').set(bearer(st.accessToken)).expect(403);
      await http(app).get('/api/v1/__probe/collect').set(bearer(ba.accessToken)).expect(200);
      await http(app).get('/api/v1/__probe/collect').set(bearer(st.accessToken)).expect(403);
    });

    it('route without an access rule is denied even for Super Admin (default deny)', async () => {
      const sa = await login(app, world, await createUser(prisma, world, 'super_admin'));
      await http(app).get('/api/v1/__probe/undeclared').set(bearer(sa.accessToken)).expect(403);
      await http(app).get('/api/v1/__probe/public').expect(200);
    });

    it('Branch Admin role on a deactivated branch gives no permissions', async () => {
      const w2 = await createWorld(prisma, 'inactive');
      const u = await createUser(prisma, w2, 'branch_admin', w2.branchB);
      const t = await login(app, w2, u);
      await http(app).get('/api/v1/__probe/collect').set(bearer(t.accessToken)).expect(200);
      await prisma.branch.update({ where: { id: w2.branchB }, data: { isActive: false } });
      await http(app).get('/api/v1/__probe/collect').set(bearer(t.accessToken)).expect(403);
    });
  });

  describe('secrets never leak', () => {
    it('audit logs contain no passwords or tokens', async () => {
      const u = await createUser(prisma, world, 'student');
      const t = await login(app, world, u);
      await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: t.refreshToken })
        .expect(200);
      const logs = await prisma.auditLog.findMany({ where: { instituteId: world.instituteId } });
      expect(logs.length).toBeGreaterThan(0);
      const dump = JSON.stringify(logs, (_, v) => (typeof v === 'bigint' ? v.toString() : v));
      expect(dump).not.toContain(TEST_PASSWORD);
      expect(dump).not.toContain(t.refreshToken);
      expect(dump).not.toContain(t.accessToken);
      expect(dump).not.toMatch(/\$argon2/);
    });
  });
});
