import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { type CredentialCheck, RazorpayClient } from '../src/finance/gateway/razorpay.client';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.random().toString(36).slice(2, 10);

/**
 * Fake Razorpay: asli network call kabhi nahi.
 * secret "good..." = sahi keys, "down..." = Razorpay unreachable, baaki = 401.
 */
class FakeRazorpay {
  calls: string[] = [];
  async checkCredentials(keyId: string, secret: string): Promise<CredentialCheck> {
    this.calls.push(keyId);
    if (secret.startsWith('good')) return { ok: true };
    if (secret.startsWith('down')) return { ok: false, reason: 'unreachable' };
    return { ok: false, reason: 'invalid_credentials', httpStatus: 401 };
  }
}

const GOOD = 'goodSecretValue1234567';
const GOOD2 = 'goodRotatedSecret98765';
const BAD = 'wrongSecretValue123456';
const WEBHOOK = 'whsec-branch-a-123456';

describe('Phase 9 M1: branch payment gateway accounts (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const fake = new FakeRazorpay();
  let A: World;
  let B: World;
  let sa: Tokens, ba: Tokens, baB: Tokens, tr: Tokens, st: Tokens, acc: Tokens, saOther: Tokens;
  const base = '/api/v1/finance/gateway-accounts';

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: RazorpayClient, useValue: fake }]);
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'p9a');
    B = await createWorld(prisma, 'p9b');
    const users = await Promise.all([
      createUser(prisma, A, 'super_admin'),
      createUser(prisma, A, 'branch_admin', A.branchA),
      createUser(prisma, A, 'branch_admin', A.branchB),
      createUser(prisma, A, 'trainer', A.branchA),
      createUser(prisma, A, 'student', A.branchA),
      createUser(prisma, A, 'accountant', A.branchA),
    ]);
    [sa, ba, baB, tr, st, acc] = await Promise.all(users.map((u) => login(app, A, u)));
    saOther = await login(app, B, await createUser(prisma, B, 'super_admin'));
  });

  afterAll(async () => {
    await app.close();
  });

  const create = (t: Tokens, body: Record<string, unknown>) =>
    http(app).post(base).set(auth(t)).send(body);

  it('denies trainer, student and accountant', async () => {
    for (const t of [tr, st, acc]) {
      await http(app).get(base).set(auth(t)).expect(403);
      await create(t, {
        branchId: A.branchA,
        env: 'test',
        keyId: `rzp_test_${rnd()}`,
        keySecret: GOOD,
      }).expect(403);
    }
  });

  let accA: string;
  let keyA: string;

  it('Branch Admin connects own branch; secret is encrypted and never returned or audited', async () => {
    keyA = `rzp_test_${rnd()}`;
    const res = await create(ba, {
      branchId: A.branchA,
      env: 'test',
      keyId: keyA,
      keySecret: BAD,
      displayName: 'Branch A Razorpay',
    }).expect(201);
    const d = res.body.data;
    accA = d.id;
    expect(d).toMatchObject({
      status: 'draft',
      env: 'test',
      keyId: keyA,
      keySecretSet: true,
      webhookSecretSet: false,
      paymentsReady: false,
      webhookPath: `/api/v1/finance/webhooks/razorpay/${accA}`,
    });
    const body = JSON.stringify(res.body);
    expect(body).not.toContain(BAD);
    expect(body).not.toMatch(/keySecretEnc|swenc1/);

    const row = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    expect(row.keySecretEnc.startsWith('swenc1.')).toBe(true);
    expect(row.keySecretEnc).not.toContain(BAD);

    const logs = await prisma.auditLog.findMany({ where: { entityId: accA } });
    expect(logs.map((l) => l.action)).toContain('gateway_account.created');
    expect(JSON.stringify(logs.map((l) => [l.beforeValue, l.afterValue]))).not.toContain(BAD);
  });

  it('blocks another branch, wrong key prefix and duplicates', async () => {
    await create(ba, {
      branchId: A.branchB,
      env: 'test',
      keyId: `rzp_test_${rnd()}`,
      keySecret: GOOD,
    })
      .expect(403)
      .expect((r) => expect(r.body.error.code).toBe('BRANCH_SCOPE_DENIED'));
    await create(ba, {
      branchId: A.branchA,
      env: 'test',
      keyId: `rzp_live_${rnd()}`,
      keySecret: GOOD,
    })
      .expect(422)
      .expect((r) => expect(r.body.error.code).toBe('KEY_ENV_MISMATCH'));
    await create(ba, {
      branchId: A.branchA,
      env: 'test',
      keyId: `rzp_test_${rnd()}`,
      keySecret: GOOD,
    })
      .expect(409)
      .expect((r) => expect(r.body.error.code).toBe('GATEWAY_ACCOUNT_EXISTS'));
    await create(ba, {
      branchId: A.branchA,
      env: 'test',
      keyId: 'not-a-key',
      keySecret: GOOD,
    }).expect(400);
  });

  it('live mode: Branch Admin forbidden, Super Admin blocked while live payments are off', async () => {
    await create(ba, {
      branchId: A.branchA,
      env: 'live',
      keyId: `rzp_live_${rnd()}`,
      keySecret: GOOD,
    }).expect(403);
    await create(sa, {
      branchId: A.branchA,
      env: 'live',
      keyId: `rzp_live_${rnd()}`,
      keySecret: GOOD,
    })
      .expect(422)
      .expect((r) => expect(r.body.error.code).toBe('LIVE_PAYMENTS_DISABLED'));
  });

  it('branch and tenant isolation on read', async () => {
    const accB = (
      await create(sa, {
        branchId: A.branchB,
        env: 'test',
        keyId: `rzp_test_${rnd()}`,
        keySecret: GOOD,
      }).expect(201)
    ).body.data.id as string;
    const listA = (await http(app).get(base).set(auth(ba)).expect(200)).body.data as {
      id: string;
    }[];
    expect(listA.map((x) => x.id)).toEqual([accA]);
    await http(app).get(`${base}/${accB}`).set(auth(ba)).expect(404);
    await http(app).post(`${base}/${accB}/verify`).set(auth(ba)).expect(404);
    const listB = (await http(app).get(base).set(auth(baB)).expect(200)).body.data as {
      id: string;
    }[];
    expect(listB.map((x) => x.id)).toEqual([accB]);
    const listSa = (await http(app).get(base).set(auth(sa)).expect(200)).body.data as {
      id: string;
    }[];
    expect(listSa.map((x) => x.id).sort()).toEqual([accA, accB].sort());
    await http(app).get(`${base}/${accA}`).set(auth(saOther)).expect(404);
    expect((await http(app).get(base).set(auth(saOther)).expect(200)).body.data).toEqual([]);
  });

  it('activate needs a successful test, fresh verification and a webhook secret', async () => {
    await http(app)
      .post(`${base}/${accA}/activate`)
      .set(auth(ba))
      .expect(409)
      .expect((r) => expect(r.body.error.code).toBe('GATEWAY_NOT_VERIFIED'));

    await http(app)
      .post(`${base}/${accA}/verify`)
      .set(auth(ba))
      .expect(422)
      .expect((r) => expect(r.body.error.code).toBe('GATEWAY_CREDENTIALS_INVALID'));
    expect((await http(app).get(`${base}/${accA}`).set(auth(ba))).body.data.status).toBe('error');

    // Galat nayi key: save nahi hoti
    const before = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({ keySecret: 'wrongAgain1234567890', reason: 'retry' })
      .expect(422);
    const after = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    expect(after.keySecretEnc).toBe(before.keySecretEnc);

    // Sahi key: verify hokar save
    const fixed = await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({ keySecret: GOOD, reason: 'Correct secret from dashboard' })
      .expect(200);
    expect(fixed.body.data.status).toBe('verified');
    expect(fixed.body.data.lastVerifiedAt).toBeTruthy();

    await http(app)
      .post(`${base}/${accA}/activate`)
      .set(auth(ba))
      .expect(422)
      .expect((r) => expect(r.body.error.code).toBe('WEBHOOK_SECRET_REQUIRED'));

    await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({ webhookSecret: WEBHOOK, reason: 'Webhook created' })
      .expect(200);

    // Stale verification
    await prisma.paymentGatewayAccount.update({
      where: { id: accA },
      data: { lastVerifiedAt: new Date(Date.now() - 25 * 3600_000) },
    });
    await http(app)
      .post(`${base}/${accA}/activate`)
      .set(auth(ba))
      .expect(409)
      .expect((r) => expect(r.body.error.code).toBe('GATEWAY_VERIFICATION_STALE'));
    await http(app).post(`${base}/${accA}/verify`).set(auth(ba)).expect(200);

    const act = await http(app).post(`${base}/${accA}/activate`).set(auth(ba)).expect(200);
    expect(act.body.data).toMatchObject({
      status: 'active',
      paymentsReady: true,
      webhookSecretSet: true,
    });
  });

  it('network failure does not switch off an active account', async () => {
    await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({ keySecret: 'downSecretValue12345', reason: 'rotation' })
      .expect(502);
    const row = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    expect(row.status).toBe('active');
  });

  it('webhook secret rotation keeps the previous one for 24 hours', async () => {
    const before = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({
        webhookSecret: 'whsec-rotated-7654321',
        keySecret: GOOD2,
        reason: 'Quarterly rotation',
      })
      .expect(200);
    const row = await prisma.paymentGatewayAccount.findUniqueOrThrow({ where: { id: accA } });
    expect(row.status).toBe('active');
    expect(row.prevWebhookSecretEnc).toBe(before.webhookSecretEnc);
    expect(row.prevWebhookSecretUntil!.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(row.keySecretEnc).not.toBe(before.keySecretEnc);
  });

  it('disable needs a reason, is final, and the row cannot be deleted or moved', async () => {
    await http(app).post(`${base}/${accA}/disable`).set(auth(ba)).send({}).expect(400);
    const d = await http(app)
      .post(`${base}/${accA}/disable`)
      .set(auth(ba))
      .send({ reason: 'Closing this account' })
      .expect(200);
    expect(d.body.data).toMatchObject({
      status: 'disabled',
      paymentsReady: false,
      disabledReason: 'Closing this account',
    });
    await http(app)
      .patch(`${base}/${accA}`)
      .set(auth(ba))
      .send({ displayName: 'x', reason: 'edit' })
      .expect(409);
    await http(app).post(`${base}/${accA}/verify`).set(auth(ba)).expect(409);

    await expect(prisma.paymentGatewayAccount.delete({ where: { id: accA } })).rejects.toThrow(
      /APPEND_ONLY/,
    );
    await expect(
      prisma.paymentGatewayAccount.update({ where: { id: accA }, data: { branchId: A.branchB } }),
    ).rejects.toThrow();

    // Disable ke baad usi branch par naya test account ban sakta hai
    await create(ba, {
      branchId: A.branchA,
      env: 'test',
      keyId: `rzp_test_${rnd()}`,
      keySecret: GOOD,
    }).expect(201);
  });

  it('database allows only one active account per branch', async () => {
    const rows = await prisma.paymentGatewayAccount.findMany({ where: { branchId: A.branchA } });
    const draft = rows.find((r) => r.status === 'draft')!;
    // Ek aur ACTIVE banane ki koshish (seedha DB): partial unique index rokta hai
    await prisma.paymentGatewayAccount.update({
      where: { id: draft.id },
      data: {
        status: 'active',
        lastVerifiedAt: new Date(),
        activatedAt: new Date(),
        webhookSecretEnc: draft.keySecretEnc,
      },
    });
    const other = await prisma.paymentGatewayAccount.findFirstOrThrow({ where: { id: accA } });
    expect(other.status).toBe('disabled');
    await expect(
      prisma.$executeRaw`UPDATE payment_gateway_accounts SET status = 'active' WHERE id = ${accA}::uuid`,
    ).rejects.toThrow(/unique constraint/);
  });
});
