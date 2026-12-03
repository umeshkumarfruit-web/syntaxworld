import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const today = () => new Date().toISOString().slice(0, 10);

describe('Branch-wise courses: a branch course shows only in that branch (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let A: World;
  let sa: Tokens, baA: Tokens, baB: Tokens, stA: Tokens, stB: Tokens;
  let courseA: string, shared: string;

  const api = (m: 'get' | 'post' | 'patch' | 'delete', path: string, t: Tokens) =>
    http(app)[m](`/api/v1${path}`).set(auth(t));
  const ids = async (t: Tokens) =>
    ((await api('get', '/courses?pageSize=100', t).expect(200)).body.data as { id: string }[]).map(
      (c) => c.id,
    );
  const student = async (branchId: string) => {
    const email = `bc-${rnd()}@a.test`;
    const s = (
      await api('post', '/students', sa)
        .send({ branchId, fullName: 'Branch Student', email })
        .expect(201)
    ).body.data as { temporaryPassword: string };
    return login(app, A, { email, password: s.temporaryPassword } as never);
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    A = await createWorld(prisma, 'bcr');
    sa = await login(app, A, await createUser(prisma, A, 'super_admin'));
    baA = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchA));
    baB = await login(app, A, await createUser(prisma, A, 'branch_admin', A.branchB));
    stA = await student(A.branchA);
    stB = await student(A.branchB);
  });

  afterAll(async () => {
    await app.close();
  });

  it('Branch Admin course belongs to own branch; other branch admin cannot see it', async () => {
    const c = (
      await api('post', '/courses', baA)
        .send({
          code: `RC${rnd()}`.slice(0, 10),
          title: 'Rohit Special',
          baseFee: 5000,
          status: 'published',
        })
        .expect(201)
    ).body.data;
    courseA = c.id;
    expect(c.branch).toMatchObject({ id: A.branchA });

    shared = (
      await api('post', '/courses', sa)
        .send({
          code: `SH${rnd()}`.slice(0, 10),
          title: 'Shared',
          baseFee: 4000,
          status: 'published',
        })
        .expect(201)
    ).body.data.id;

    expect(await ids(baA)).toEqual(expect.arrayContaining([courseA, shared]));
    expect(await ids(baB)).toContain(shared);
    expect(await ids(baB)).not.toContain(courseA);
    await api('get', `/courses/${courseA}`, baB).expect(404);
    await api('patch', `/courses/${courseA}`, baB).send({ title: 'Taken over' }).expect(404);
    expect(await ids(sa)).toEqual(expect.arrayContaining([courseA, shared]));

    // BA cannot pick another branch, cannot touch a shared course
    await api('post', '/courses', baA)
      .send({ code: `X${rnd()}`.slice(0, 10), title: 'Sneaky', baseFee: 1, branchId: A.branchB })
      .expect(404);
    const sh = await api('patch', `/courses/${shared}`, baA)
      .send({ title: 'Mine now' })
      .expect(403);
    expect(sh.body.error.code).toBe('COURSE_SHARED');
    await api('patch', `/courses/${courseA}`, baA).send({ title: 'Rohit Special 2' }).expect(200);
  });

  it('students: app shows only own-branch and shared courses', async () => {
    expect(await ids(stA)).toEqual(expect.arrayContaining([courseA, shared]));
    expect(await ids(stB)).toContain(shared);
    expect(await ids(stB)).not.toContain(courseA);
    await api('get', `/courses/${courseA}`, stB).expect(404);
    await api('get', `/me/courses/${courseA}/batches`, stB).expect(404);
    await api('post', '/me/admission-requests', stB).send({ courseId: courseA }).expect(404);
    await api('get', `/me/courses/${courseA}/batches`, stA).expect(200);
  });

  it('a batch can only use shared or own-branch courses; SA can move or share a course', async () => {
    const batch = (branchId: string, courseIds: string[]) =>
      api('post', '/batches', sa).send({
        branchId,
        code: `B${rnd()}`.slice(0, 8),
        name: 'Batch',
        startDate: today(),
        courseIds,
      });
    await batch(A.branchB, [courseA]).expect(404);
    await batch(A.branchB, [shared]).expect(201);
    await batch(A.branchA, [courseA, shared]).expect(201);

    // shared course is used in branch B -> cannot become branch A only
    const mv = await api('patch', `/courses/${shared}`, sa)
      .send({ branchId: A.branchA })
      .expect(409);
    expect(mv.body.error.code).toBe('COURSE_USED_IN_OTHER_BRANCH');
    const lock = await api('patch', `/courses/${courseA}`, baA)
      .send({ branchId: null })
      .expect(403);
    expect(lock.body.error.code).toBe('COURSE_BRANCH_LOCKED');

    // SA makes the branch course available to all branches
    await api('patch', `/courses/${courseA}`, sa).send({ branchId: null }).expect(200);
    expect(await ids(stB)).toContain(courseA);
  });
});
