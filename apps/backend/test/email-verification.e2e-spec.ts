import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { MessageSender, type OutgoingMessage } from '../src/messaging/message-sender';
import { createTestApp, createUser, createWorld, http, type World } from './fixtures';

/** Captures emails instead of sending them */
class FakeMailer {
  enabled = true;
  sent: OutgoingMessage[] = [];
  canSend(channel: string) {
    return channel === 'email';
  }
  async send(m: OutgoingMessage) {
    this.sent.push(m);
  }
}

const rnd = () => Math.random().toString(36).slice(2, 8);

describe('Email verification on student self-registration (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const mail = new FakeMailer();
  let W: World;

  const sendCode = (email: string) =>
    http(app).post('/api/v1/auth/register/send-code').send({ instituteSlug: W.slug, email });
  const register = (email: string, emailCode?: string) =>
    http(app)
      .post('/api/v1/auth/register')
      .send({
        instituteSlug: W.slug,
        email,
        phone: `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
        password: 'Student12345',
        fullName: 'Verify Me',
        branchId: W.branchA,
        ...(emailCode ? { emailCode } : {}),
      });
  const lastCode = (email: string) =>
    [...mail.sent].reverse().find((m) => m.to === email)!.vars.code;

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: MessageSender, useValue: mail }]);
    prisma = app.get(PrismaService);
    W = await createWorld(prisma, `mail${rnd()}`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('app can ask whether a code is needed', async () => {
    const r = await http(app).get('/api/v1/auth/register/options').expect(200);
    expect(r.body.data).toEqual({ emailVerification: true });
  });

  it('register without email or without code is refused', async () => {
    const noEmail = await http(app)
      .post('/api/v1/auth/register')
      .send({
        instituteSlug: W.slug,
        phone: '9811122233',
        password: 'Student12345',
        fullName: 'No Mail',
        branchId: W.branchA,
      })
      .expect(400);
    expect(noEmail.body.error.code).toBe('EMAIL_REQUIRED');
    const r = await register(`a-${rnd()}@x.test`).expect(422);
    expect(r.body.error.code).toBe('EMAIL_CODE_REQUIRED');
  });

  it('code emailed -> wrong code counted -> right code creates a verified account (once)', async () => {
    const email = `Stu-${rnd()}@X.test`;
    const s = await sendCode(email).expect(200);
    expect(s.body.data).toMatchObject({ sent: true, expiresInMinutes: 10 });
    const code = lastCode(email.toLowerCase());
    expect(code).toMatch(/^\d{6}$/);
    expect(mail.sent.at(-1)!.template).toBe('email_verification');
    // code never stored in clear
    const row = await prisma.emailVerification.findFirstOrThrow({
      where: { email: email.toLowerCase() },
    });
    expect(row.codeHash).not.toContain(code);

    // immediate resend is blocked
    expect((await sendCode(email).expect(429)).body.error.code).toBe('CODE_RECENTLY_SENT');

    const wrong = code === '000000' ? '111111' : '000000';
    expect((await register(email, wrong).expect(422)).body.error.code).toBe('INVALID_EMAIL_CODE');
    expect(
      (await prisma.emailVerification.findUniqueOrThrow({ where: { id: row.id } })).attempts,
    ).toBe(1);

    const ok = await register(email, code).expect(201);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: ok.body.data.userId } });
    expect(u.email).toBe(email.toLowerCase());
    expect(u.emailVerifiedAt).toBeTruthy();

    // same code cannot make a second account; existing email cannot get a new code
    expect((await register(`other-${rnd()}@x.test`, code).expect(422)).body.error.code).toBe(
      'INVALID_EMAIL_CODE',
    );
    expect((await sendCode(email).expect(409)).body.error.code).toBe('ACCOUNT_EXISTS');
  });

  it('5 wrong tries lock the code; expired code is refused', async () => {
    const email = `lock-${rnd()}@x.test`;
    await sendCode(email).expect(200);
    const code = lastCode(email);
    const wrong = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) await register(email, wrong).expect(422);
    const locked = await register(email, code).expect(422);
    expect(locked.body.error.message).toMatch(/Too many wrong tries/);

    const email2 = `exp-${rnd()}@x.test`;
    await sendCode(email2).expect(200);
    await prisma.emailVerification.updateMany({
      where: { email: email2 },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect((await register(email2, lastCode(email2)).expect(422)).body.error.message).toMatch(
      /expired/,
    );
  });

  it('admin-created accounts are not affected', async () => {
    const u = await createUser(prisma, W, 'student', W.branchA);
    await http(app)
      .post('/api/v1/auth/login')
      .send({ instituteSlug: W.slug, identifier: u.email, password: u.password })
      .expect(200);
  });
});
