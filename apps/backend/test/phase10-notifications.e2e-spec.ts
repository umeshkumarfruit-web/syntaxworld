import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { TEMPLATES } from '../src/notifications/notification-templates';
import {
  createTestApp,
  createUser,
  createWorld,
  http,
  login,
  type TestUser,
  type World,
} from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);

/**
 * Phase 10 step 1: notification foundation - templates, delivery log, recipient resolver.
 * 3 branches (A, B, C) + ek doosra institute (tenant isolation).
 */
describe('Phase 10 notifications foundation (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let notify: NotificationsService;
  let W: World, W2: World;
  let branchC: string;
  let sa: TestUser, baA: TestUser, baB: TestUser, baC: TestUser, sa2: TestUser;
  let saT: Tokens, baAT: Tokens, baBT: Tokens, sa2T: Tokens;
  let stA: string, stB: string, stC: string, stOther: string;
  let stAT: Tokens;

  const api = (method: 'get' | 'post', path: string, t: Tokens) =>
    http(app)[method](`/api/v1${path}`).set(auth(t));

  const student = async (w: World, saTokens: Tokens, branchId: string, u?: TestUser) => {
    const id = (
      await api('post', '/students', saTokens)
        .send({
          branchId,
          fullName: 'Notify Student',
          phone: `+9197${String(rnd()).padStart(8, '0')}`,
        })
        .expect(201)
    ).body.data.student.id as string;
    const email = `ns-${rnd()}@${w.slug}.test`;
    const pw = await prisma.user.findUniqueOrThrow({
      where: { id: u?.id ?? sa.id },
      select: { passwordHash: true },
    });
    await prisma.user.update({
      where: { id },
      data: { email, passwordHash: pw.passwordHash, status: 'active' },
    });
    return { id, email };
  };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    notify = app.get(NotificationsService);
    W = await createWorld(prisma, 'ntf');
    W2 = await createWorld(prisma, 'ntf2');
    branchC = (
      await prisma.branch.create({
        data: { instituteId: W.instituteId, code: 'BRC', name: 'Branch C' },
      })
    ).id;
    sa = await createUser(prisma, W, 'super_admin');
    baA = await createUser(prisma, W, 'branch_admin', W.branchA);
    baB = await createUser(prisma, W, 'branch_admin', W.branchB);
    baC = await createUser(prisma, W, 'branch_admin', branchC);
    sa2 = await createUser(prisma, W2, 'super_admin');
    [saT, baAT, baBT] = await Promise.all([sa, baA, baB].map((u) => login(app, W, u)));
    sa2T = await login(app, W2, sa2);

    const a = await student(W, saT, W.branchA);
    stA = a.id;
    stB = (await student(W, saT, W.branchB)).id;
    stC = (await student(W, saT, branchC)).id;
    stOther = (await student(W2, sa2T, W2.branchA, sa2)).id;
    stAT = await login(app, W, { id: stA, email: a.email, password: sa.password });
  });

  afterAll(async () => {
    await app.close();
  });

  it('templates are English only and render their variables', () => {
    for (const [key, tpl] of Object.entries(TEMPLATES)) {
      const v = new Proxy({}, { get: (_t, p) => `<${String(p)}>` }) as never;
      const text = `${tpl.title(v)} ${tpl.body(v)}`;
      // eslint-disable-next-line no-control-regex
      expect({ key, ascii: /^[\x00-\x7F…]*$/.test(text) }).toEqual({ key, ascii: true });
    }
    expect(TEMPLATES['payment.success'].body({ amount: '500.00', receiptNo: 'R-1' })).toBe(
      'We received your online payment of Rs. 500.00. Receipt R-1.',
    );
  });

  it('role recipients stay inside the branch (students never leak to other branches)', async () => {
    const r = (roles: Parameters<NotificationsService['resolveRoles']>[2], b: string | null) =>
      prisma.$transaction((tx) => notify.resolveRoles(tx, W.instituteId, roles, b));

    const studentsA = await r(['student'], W.branchA);
    expect(studentsA).toContain(stA);
    expect(studentsA).not.toContain(stB);
    expect(studentsA).not.toContain(stC);
    expect(studentsA).not.toContain(stOther);

    const all = await r(['student'], null);
    expect(all).toEqual(expect.arrayContaining([stA, stB, stC]));
    expect(all).not.toContain(stOther);

    const adminsB = await r(['branch_admin', 'super_admin'], W.branchB);
    expect(adminsB.sort()).toEqual([baB.id, sa.id].sort());

    // Sirf branch_admin (SA nahi maanga) -> SA bhi nahi
    expect(await r(['branch_admin'], branchC)).toEqual([baC.id]);
  });

  it('send: writes the delivery log, tags institute/branch/template, honours opt-out and tenant', async () => {
    await http(app)
      .put('/api/v1/me/notification-preferences')
      .set(auth(stAT))
      .send({ items: [{ channel: 'in_app', category: 'fees', enabled: false }] })
      .expect(200);

    const sent = await prisma.$transaction((tx) =>
      notify.send(tx, {
        template: 'payment.success',
        vars: { amount: '100.00', receiptNo: 'R-T1' },
        instituteId: W.instituteId,
        branchId: W.branchA,
        // stA ne fees band ki hai; stOther doosre institute ka hai (kabhi nahi jaana chahiye)
        to: { userIds: [stA, stB, stOther] },
        data: { route: '/fees' },
      }),
    );
    expect(sent).toBe(1);

    const ev = await prisma.notificationEvent.findFirstOrThrow({
      where: { instituteId: W.instituteId, templateKey: 'payment.success' },
      orderBy: { createdAt: 'desc' },
    });
    expect(ev).toMatchObject({
      branchId: W.branchA,
      recipients: 1,
      skipped: 1,
      status: 'delivered',
    });

    const n = await prisma.notification.findFirstOrThrow({ where: { eventId: ev.id } });
    expect(n).toMatchObject({
      userId: stB,
      instituteId: W.instituteId,
      branchId: W.branchA,
      templateKey: 'payment.success',
      title: 'Payment received',
      type: 'payment_received',
    });
    expect(await prisma.notification.count({ where: { userId: stOther } })).toBe(0);
    expect(await prisma.notification.count({ where: { eventId: ev.id, userId: stA } })).toBe(0);

    const none = await prisma.$transaction((tx) =>
      notify.send(tx, {
        template: 'admission.approved',
        vars: { course: 'X' },
        instituteId: W.instituteId,
        to: { userIds: [stOther] },
      }),
    );
    expect(none).toBe(0);
    expect(
      await prisma.notificationEvent.count({
        where: {
          instituteId: W.instituteId,
          templateKey: 'admission.approved',
          status: 'no_recipients',
        },
      }),
    ).toBe(1);
  });

  it('a branch announcement reaches only that branch; the log is visible per branch', async () => {
    await api('post', '/announcements', saT)
      .send({ scope: 'branch', branchId: W.branchB, title: 'Branch B notice', body: 'Only for B.' })
      .expect(201);
    const got = await prisma.notification.findMany({
      where: { instituteId: W.instituteId, title: 'Branch B notice' },
      select: { userId: true, branchId: true, templateKey: true },
    });
    const users = got.map((g) => g.userId);
    expect(users).toContain(stB);
    expect(users).not.toContain(stA);
    expect(users).not.toContain(stC);
    expect(got.every((g) => g.branchId === W.branchB && g.templateKey === 'announcement.new')).toBe(
      true,
    );

    // BA A: sirf branch A ke events
    const a = await api('get', '/notifications/events', baAT).expect(200);
    const aBranches = new Set(a.body.data.map((e: { branchId: string }) => e.branchId));
    expect([...aBranches]).toEqual([W.branchA]);
    await api('get', `/notifications/events?branchId=${W.branchB}`, baAT).expect(403);

    // BA B: announcement event dikhta hai, recipients ginti ke saath
    const b = await api('get', '/notifications/events?template=announcement.new', baBT).expect(200);
    expect(b.body.data[0]).toMatchObject({
      branchId: W.branchB,
      branchName: 'Branch B',
      status: 'delivered',
    });
    expect(b.body.data[0].recipients).toBeGreaterThanOrEqual(1);

    // SA: sab (institute-wide bhi); doosre institute ka SA kuch nahi
    const all = await api('get', '/notifications/events?pageSize=100', saT).expect(200);
    expect(all.body.meta.total).toBeGreaterThanOrEqual(3);
    expect(all.body.data.some((e: { branchId: string | null }) => e.branchId === null)).toBe(true);
    const other = await api('get', '/notifications/events?pageSize=100', sa2T).expect(200);
    const mine = new Set(all.body.data.map((e: { id: string }) => e.id));
    expect(other.body.data.filter((e: { id: string }) => mine.has(e.id))).toEqual([]);

    // Student ke paas permission nahi; galat template = 400
    await api('get', '/notifications/events', stAT).expect(403);
    await api('get', '/notifications/events?template=nope', saT).expect(400);
  });
});
