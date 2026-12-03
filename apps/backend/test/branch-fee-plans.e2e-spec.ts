import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);

describe('Fee plans: new course gets a full-payment plan; Branch Admin manages own-branch EMI plans (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, baA: Tokens, baB: Tokens;

  const api = (m: 'get' | 'post' | 'patch', path: string, t: Tokens) =>
    http(app)[m](`/api/v1${path}`).set(auth(t));
  const course = async (t: Tokens, baseFee: number) =>
    (
      await api('post', '/courses', t)
        .send({
          code: `FP${rnd()}`.slice(0, 10),
          title: 'Fee Plan Course',
          baseFee,
          status: 'published',
        })
        .expect(201)
    ).body.data.id as string;
  const plans = async (t: Tokens, courseId: string) =>
    (await api('get', `/fee-plans?courseId=${courseId}`, t).expect(200)).body.data as {
      id: string;
      name: string;
      totalAmount: string;
      installmentCount: number;
    }[];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'bfp');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
  });

  afterAll(async () => {
    await app.close();
  });

  it('a new course with a fee gets a "Full payment" plan; a free course gets none', async () => {
    const c = await course(baA, 8000);
    expect(await plans(baA, c)).toEqual([
      expect.objectContaining({
        name: 'Full payment',
        totalAmount: '8000.00',
        installmentCount: 1,
      }),
    ]);
    expect(await plans(sa, await course(sa, 0))).toEqual([]);
  });

  it('Branch Admin creates and edits EMI plans for own-branch courses only', async () => {
    const mine = await course(baA, 9000);
    const emi = (
      await api('post', '/fee-plans', baA)
        .send({
          courseId: mine,
          name: '3 EMI',
          totalAmount: 9000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 3000 },
            { seq: 2, dueAfterDays: 30, amount: 3000 },
            { seq: 3, dueAfterDays: 60, amount: 3000 },
          ],
        })
        .expect(201)
    ).body.data;
    expect(emi.installmentCount).toBe(3);
    await api('patch', `/fee-plans/${emi.id}`, baA).send({ isActive: false }).expect(200);

    // other branch admin: cannot see or touch
    expect((await plans(baB, mine)).length).toBe(0);
    await api('get', `/fee-plans/${emi.id}`, baB).expect(404);
    await api('patch', `/fee-plans/${emi.id}`, baB).send({ name: 'Hijack' }).expect(404);
    await api('post', '/fee-plans', baB)
      .send({
        courseId: mine,
        name: 'Full',
        totalAmount: 1,
        installments: [{ seq: 1, dueAfterDays: 0, amount: 1 }],
      })
      .expect(404);

    // shared course: only Super Admin
    const shared = await course(sa, 5000);
    const r = await api('post', '/fee-plans', baA)
      .send({
        courseId: shared,
        name: '2 EMI',
        totalAmount: 5000,
        installments: [
          { seq: 1, dueAfterDays: 0, amount: 2500 },
          { seq: 2, dueAfterDays: 30, amount: 2500 },
        ],
      })
      .expect(403);
    expect(r.body.error.code).toBe('COURSE_SHARED');
    expect((await plans(baA, shared)).length).toBe(1);
  });
});
