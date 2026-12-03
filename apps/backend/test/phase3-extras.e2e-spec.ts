import type { NestExpressApplication } from '@nestjs/platform-express';
import { AuthService } from '../src/auth/auth.service';
import { PrismaService } from '../src/database/prisma.service';
import { MessageSender, type OutgoingMessage } from '../src/messaging/message-sender';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);
const PDF = Buffer.from('%PDF-1.4\n%test\n');

describe('Files, password reset, users (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let B: World;
  let saA: Tokens, baA: Tokens, trA: Tokens, trA2: Tokens, saB: Tokens;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'xa');
    B = await createWorld(prisma, 'xb');
    saA = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    trA = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    trA2 = await login(app, A, await createUser(prisma, A, 'trainer', A.branchA));
    saB = await login(app, B, await createUser(prisma, B, 'super_admin'));
  });

  afterAll(async () => {
    await app.close();
  });

  // ---------------------------------------------------------------- files
  describe('files', () => {
    let fileId: string;

    it('uploads a real PNG; type comes from bytes, not from the client', async () => {
      const res = await http(app)
        .post('/api/v1/files')
        .set(auth(trA))
        .attach('file', PNG, { filename: '../../photo "x".exe', contentType: 'text/html' })
        .expect(201);
      expect(res.body.data).toMatchObject({
        mimeType: 'image/png',
        originalName: 'photo_x_.png',
        sizeBytes: PNG.length,
        scanStatus: 'clean',
      });
      expect(res.body.data.storageKey).toBeUndefined();
      fileId = res.body.data.id;
    });

    it('rejects disallowed content even if it claims to be an image', async () => {
      const r = await http(app)
        .post('/api/v1/files')
        .set(auth(trA))
        .attach('file', Buffer.from('<script>alert(1)</script>'), {
          filename: 'x.png',
          contentType: 'image/png',
        })
        .expect(422);
      expect(r.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
      await http(app).post('/api/v1/files').set(auth(trA)).expect(400); // no file
      await http(app).post('/api/v1/files').attach('file', PDF, { filename: 'a.pdf' }).expect(401); // not logged in
    });

    it('downloads as attachment with nosniff; uploader and admins only', async () => {
      const res = await http(app)
        .get(`/api/v1/files/${fileId}/content`)
        .set(auth(trA))
        .buffer(true)
        .parse((r, cb) => {
          const chunks: Buffer[] = [];
          r.on('data', (c: Buffer) => chunks.push(c));
          r.on('end', () => cb(null, Buffer.concat(chunks)));
        })
        .expect(200);
      expect(res.headers['content-type']).toBe('image/png');
      expect(res.headers['content-disposition']).toBe('attachment; filename="photo_x_.png"');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);

      await http(app).get(`/api/v1/files/${fileId}`).set(auth(saA)).expect(200);
      await http(app).get(`/api/v1/files/${fileId}`).set(auth(baA)).expect(200);
      await http(app).get(`/api/v1/files/${fileId}`).set(auth(trA2)).expect(404); // other trainer
      await http(app).get(`/api/v1/files/${fileId}/content`).set(auth(saB)).expect(404); // other tenant
    });

    it('upload is audited and stored under the institute folder', async () => {
      const f = await prisma.file.findUniqueOrThrow({ where: { id: fileId } });
      expect(f.storageKey.startsWith(`${A.instituteId}/`)).toBe(true);
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(
        await prisma.auditLog.count({ where: { action: 'file.uploaded', entityId: fileId } }),
      ).toBe(1);
    });
  });

  // ------------------------------------------------------- password reset
  describe('password reset', () => {
    let sent: OutgoingMessage[];

    beforeAll(() => {
      const sender = app.get(MessageSender);
      sent = [];
      Object.defineProperty(sender, 'enabled', { get: () => true, configurable: true });
      jest.spyOn(sender, 'canSend').mockReturnValue(true);
      jest.spyOn(sender, 'send').mockImplementation((m) => {
        sent.push(m);
        return Promise.resolve();
      });
    });

    it('forgot-password: same answer for real and unknown accounts; token only to the real one', async () => {
      const u = await createUser(prisma, A, 'trainer', A.branchA);
      const a = await http(app)
        .post('/api/v1/auth/forgot-password')
        .send({ instituteSlug: A.slug, identifier: u.email })
        .expect(202);
      const b = await http(app)
        .post('/api/v1/auth/forgot-password')
        .send({ instituteSlug: A.slug, identifier: 'nobody@nowhere.test' })
        .expect(202);
      expect(a.body).toEqual(b.body);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ channel: 'email', to: u.email, template: 'password_reset' });
    });

    it('reset works once, logs out every device, and the new password works', async () => {
      sent.length = 0;
      const u = await createUser(prisma, A, 'trainer', A.branchA);
      const old = await login(app, A, u);
      await http(app)
        .post('/api/v1/auth/forgot-password')
        .send({ instituteSlug: A.slug, identifier: u.email })
        .expect(202);
      const token = sent[0].vars.token;

      await http(app)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: 'onlyletterspassword' })
        .expect(422);
      await http(app)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: 'Brand-new-pass-77' })
        .expect(204);

      await http(app).get('/api/v1/auth/me').set(auth(old)).expect(401); // old session ended
      await http(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: old.refreshToken })
        .expect(401);
      await login(app, A, { ...u, password: 'Brand-new-pass-77' });

      const again = await http(app)
        .post('/api/v1/auth/reset-password')
        .send({ token, newPassword: 'Another-pass-88' })
        .expect(422);
      expect(again.body.error.code).toBe('INVALID_RESET_TOKEN');
      expect(
        await prisma.auditLog.count({ where: { action: 'auth.password_reset', entityId: u.id } }),
      ).toBe(1);
    });

    it('rejects tampered, foreign and access tokens; blocked users get nothing', async () => {
      sent.length = 0;
      const garbage = await http(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: 'x'.repeat(40), newPassword: 'Brand-new-pass-77' })
        .expect(422);
      expect(garbage.body.error.code).toBe('INVALID_RESET_TOKEN');
      // access token reset token ki jagah nahi chalta
      await http(app)
        .post('/api/v1/auth/reset-password')
        .send({ token: trA.accessToken, newPassword: 'Brand-new-pass-77' })
        .expect(422);

      const blocked = await createUser(prisma, A, 'trainer', A.branchA);
      await prisma.user.update({ where: { id: blocked.id }, data: { status: 'blocked' } });
      // HTTP rate limit (3 / 10 min) pehle hi upar use ho chuki - service seedha call
      await app
        .get(AuthService)
        .forgotPassword({ instituteSlug: A.slug, identifier: blocked.email }, {});
      expect(sent).toHaveLength(0);
    });

    it('6-digit email code: wrong tries counted, works once, old code dies on resend', async () => {
      sent.length = 0;
      const u = await createUser(prisma, A, 'student', A.branchA);
      const svc = app.get(AuthService);
      // HTTP rate limits upar use ho chuki - service seedha (endpoint ka DTO wahi)
      const reset = (c: string, pw = 'Code-reset-pass-55', identifier = u.email) =>
        svc
          .resetPassword({ instituteSlug: A.slug, identifier, code: c, newPassword: pw }, {})
          .then(
            () => 'ok',
            (e: { code?: string; message: string }) => `${e.code}: ${e.message}`,
          );
      await svc.forgotPassword({ instituteSlug: A.slug, identifier: u.email }, {});
      const first = sent[0].vars.code;
      expect(first).toMatch(/^\d{6}$/);
      await svc.forgotPassword({ instituteSlug: A.slug, identifier: u.email }, {});
      const code = sent[1].vars.code;
      expect(sent[1]).toMatchObject({ channel: 'email', to: u.email });

      // purana code ab nahi chalta (naya maanga gaya)
      if (first !== code) expect(await reset(first)).toMatch(/^INVALID_RESET_CODE/);
      const wrong = code === '000000' ? '111111' : '000000';
      expect(await reset(wrong)).toMatch(/tries left/);
      expect(await reset(code, 'weakpassword')).toMatch(/^WEAK_PASSWORD/); // code not used up
      expect(await reset(code)).toBe('ok');
      await login(app, A, { ...u, password: 'Code-reset-pass-55' });
      expect(await reset(code, 'Another-pass-99')).toMatch(/^INVALID_RESET_CODE/);
      // unknown account: same error, nothing leaks
      expect(await reset(code, 'Code-reset-pass-55', 'ghost@nowhere.test')).toMatch(/^INVALID_RESET_CODE/);
    });

    it('5 wrong codes lock the code', async () => {
      sent.length = 0;
      const u = await createUser(prisma, A, 'student', A.branchA);
      const svc = app.get(AuthService);
      await svc.forgotPassword({ instituteSlug: A.slug, identifier: u.email }, {});
      const code = sent[0].vars.code;
      const wrong = code === '000000' ? '111111' : '000000';
      const reset = (c: string) =>
        svc
          .resetPassword({ instituteSlug: A.slug, identifier: u.email, code: c, newPassword: 'Code-reset-pass-55' }, {})
          .then(
            () => 'ok',
            (e: { code?: string }) => e.code,
          );
      for (let i = 0; i < 5; i++) expect(await reset(wrong)).toBe('INVALID_RESET_CODE');
      expect(await reset(code)).toBe('OTP_LOCKED');
    });
  });

  // ---------------------------------------------------------------- users
  describe('users', () => {
    let studentB: string; // Institute A, home branch B
    let trainerA: string;

    beforeAll(async () => {
      const s = await createUser(prisma, A, 'student');
      await prisma.studentProfile.create({
        data: {
          userId: s.id,
          instituteId: A.instituteId,
          homeBranchId: A.branchB,
          studentCode: `STU-T-${Date.now()}`,
          fullName: 'Student In B',
        },
      });
      studentB = s.id;
      trainerA = (await createUser(prisma, A, 'trainer', A.branchA)).id;
    });

    it('/users/me works for everyone', async () => {
      const r = await http(app).get('/api/v1/users/me').set(auth(trA)).expect(200);
      expect(r.body.data.institute.id).toBe(A.instituteId);
    });

    it('SA lists the whole institute; BA only own branch; trainer not allowed; tenants isolated', async () => {
      const sa = await http(app).get('/api/v1/users?pageSize=100').set(auth(saA)).expect(200);
      const saIds = sa.body.data.map((u: { id: string }) => u.id);
      expect(saIds).toEqual(expect.arrayContaining([studentB, trainerA]));
      const st = sa.body.data.find((u: { id: string }) => u.id === studentB);
      expect(st).toMatchObject({ type: 'student', name: 'Student In B' });

      const ba = await http(app).get('/api/v1/users?pageSize=100').set(auth(baA)).expect(200);
      const baIds = ba.body.data.map((u: { id: string }) => u.id);
      expect(baIds).toContain(trainerA);
      expect(baIds).not.toContain(studentB);
      await http(app).get(`/api/v1/users/${studentB}`).set(auth(baA)).expect(404);

      await http(app).get('/api/v1/users').set(auth(trA)).expect(403);
      const sb = await http(app).get('/api/v1/users?pageSize=100').set(auth(saB)).expect(200);
      expect(sb.body.data.map((u: { id: string }) => u.id)).not.toContain(studentB);
      await http(app).get(`/api/v1/users/${studentB}`).set(auth(saB)).expect(404);
      expect(JSON.stringify(sa.body)).not.toMatch(/passwordHash|\$argon2/);
    });

    it('status: block ends sessions; only SA blocks staff; last Super Admin cannot be blocked', async () => {
      const t = await createUser(prisma, A, 'trainer', A.branchA);
      const tTok = await login(app, A, t);
      await http(app)
        .patch(`/api/v1/users/${t.id}/status`)
        .set(auth(baA))
        .send({ status: 'blocked' })
        .expect(403);
      await http(app)
        .patch(`/api/v1/users/${t.id}/status`)
        .set(auth(saA))
        .send({ status: 'blocked' })
        .expect(200);
      await http(app).get('/api/v1/auth/me').set(auth(tTok)).expect(401);

      // BA apni hi branch ke doosre Branch Admin ko block nahi kar sakta
      const ba2 = await createUser(prisma, A, 'branch_admin', A.branchA);
      await http(app)
        .patch(`/api/v1/users/${ba2.id}/status`)
        .set(auth(baA))
        .send({ status: 'blocked' })
        .expect(403);

      // Fresh institute with exactly 2 Super Admins: one may block the other only while 2 are active
      const C = await createWorld(prisma, 'xc');
      const c1 = await createUser(prisma, C, 'super_admin');
      const c2 = await createUser(prisma, C, 'super_admin');
      const c1Tok = await login(app, C, c1);
      await http(app)
        .patch(`/api/v1/users/${c2.id}/status`)
        .set(auth(c1Tok))
        .send({ status: 'blocked' })
        .expect(200);
      // c1 is now the last active SA; nobody can block themselves anyway
      await http(app)
        .patch(`/api/v1/users/${c1.id}/status`)
        .set(auth(c1Tok))
        .send({ status: 'blocked' })
        .expect(403);
    });
  });
});
