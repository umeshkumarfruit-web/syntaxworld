import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaService } from '../src/database/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { FcmClient, type PushMessage, type PushResult } from '../src/notifications/push/fcm.client';
import { PushService } from '../src/notifications/push/push.service';
import {
  createTestApp,
  createUser,
  createWorld,
  http,
  type TestUser,
  type World,
} from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.random().toString(36).slice(2, 10);
const TOKEN = (s: string) => `fcm-token-${s}-${'x'.repeat(30)}`;

/** In-memory FCM: koi network call nahi */
class FakeFcm {
  enabled = true;
  sent: { token: string; m: PushMessage }[] = [];
  dead = new Set<string>();
  async send(token: string, m: PushMessage): Promise<PushResult> {
    if (this.dead.has(token)) return 'invalid';
    this.sent.push({ token, m });
    return 'ok';
  }
}

describe('Phase 10: phone push via FCM (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let notify: NotificationsService;
  let push: PushService;
  const fcm = new FakeFcm();
  let W: World;
  let student: TestUser;

  const mobileLogin = async (u: TestUser, deviceUid: string) =>
    (
      await http(app)
        .post('/api/v1/auth/login')
        .send({
          instituteSlug: W.slug,
          identifier: u.email,
          password: u.password,
          loginAs: 'student',
          device: { deviceUid, platform: 'android' },
        })
        .expect(200)
    ).body.data as Tokens;

  /** Background (afterCommit) dispatch band; test khud dispatch() chala kar result dekhta hai */
  const quiet = async <T>(fn: () => Promise<T>) => {
    fcm.enabled = false;
    try {
      return await fn();
    } finally {
      fcm.enabled = true;
    }
  };

  const fire = async () => {
    let eventId = '';
    await quiet(() =>
      prisma.$transaction(async (tx) => {
        await notify.send(tx, {
          template: 'announcement.new',
          vars: { title: 'Holiday', body: 'Sunday off' },
          instituteId: W.instituteId,
          to: { userIds: [student.id] },
          data: { route: '/notifications' },
        });
        eventId = (
          await tx.notificationEvent.findFirstOrThrow({
            where: { instituteId: W.instituteId },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          })
        ).id;
      }),
    );
    return push.dispatch(eventId);
  };

  beforeAll(async () => {
    app = await createTestApp([], [{ provide: FcmClient, useValue: fcm }]);
    prisma = app.get(PrismaService);
    notify = app.get(NotificationsService);
    push = app.get(PushService);
    W = await createWorld(prisma, `push${rnd()}`);
    student = await createUser(prisma, W, 'student', W.branchA);
  });

  afterAll(async () => {
    await app.close();
  });

  it('web/admin session (no device) cannot register a token', async () => {
    const admin = await createUser(prisma, W, 'branch_admin', W.branchA);
    const t = (
      await http(app)
        .post('/api/v1/auth/login')
        .send({ instituteSlug: W.slug, identifier: admin.email, password: admin.password })
        .expect(200)
    ).body.data as Tokens;
    const r = await http(app)
      .post('/api/v1/me/push-token')
      .set(auth(t))
      .send({ token: TOKEN('web') })
      .expect(422);
    expect(r.body.error.code).toBe('NO_DEVICE');
  });

  it('phone registers a token and gets the notification as a push', async () => {
    const t = await mobileLogin(student, `dev-${rnd()}-a`);
    const r = await http(app)
      .post('/api/v1/me/push-token')
      .set(auth(t))
      .send({ token: TOKEN('a') })
      .expect(200);
    expect(r.body.data).toEqual({ enabled: true });

    fcm.sent = [];
    expect(await fire()).toBe(1);
    expect(fcm.sent[0].token).toBe(TOKEN('a'));
    expect(fcm.sent[0].m.data).toMatchObject({ route: '/notifications' });
    expect(fcm.sent[0].m.data.notificationId).toBeTruthy();
  });

  it('rolled back transaction sends no push', async () => {
    fcm.sent = [];
    let eventId = '';
    await expect(
      quiet(() =>
        prisma.$transaction(async (tx) => {
          await notify.send(tx, {
            template: 'announcement.new',
            vars: { title: 'X', body: 'Y' },
            instituteId: W.instituteId,
            to: { userIds: [student.id] },
          });
          eventId = (
            await tx.notificationEvent.findFirstOrThrow({
              where: { instituteId: W.instituteId },
              orderBy: { createdAt: 'desc' },
              select: { id: true },
            })
          ).id;
          throw new Error('rollback');
        }),
      ),
    ).rejects.toThrow('rollback');
    expect(await push.dispatch(eventId)).toBe(0);
    expect(fcm.sent).toHaveLength(0);
  });

  it('login on another phone moves push there; old phone gets nothing', async () => {
    const t2 = await mobileLogin(student, `dev-${rnd()}-b`);
    await http(app)
      .post('/api/v1/me/push-token')
      .set(auth(t2))
      .send({ token: TOKEN('b') })
      .expect(200);
    fcm.sent = [];
    expect(await fire()).toBe(1);
    expect(fcm.sent.map((s) => s.token)).toEqual([TOKEN('b')]);

    // push band (opt-out) -> sirf in-app
    await http(app)
      .put('/api/v1/me/notification-preferences')
      .set(auth(t2))
      .send({ items: [{ channel: 'push', category: 'announcements', enabled: false }] })
      .expect(200);
    fcm.sent = [];
    expect(await fire()).toBe(0);
    await http(app)
      .put('/api/v1/me/notification-preferences')
      .set(auth(t2))
      .send({ items: [{ channel: 'push', category: 'announcements', enabled: true }] })
      .expect(200);

    // uninstalled app: dead token is removed
    fcm.dead.add(TOKEN('b'));
    expect(await fire()).toBe(0);
    expect(await prisma.pushToken.count({ where: { token: TOKEN('b') } })).toBe(0);
    fcm.dead.clear();

    // logout endpoint clears the token
    await http(app)
      .post('/api/v1/me/push-token')
      .set(auth(t2))
      .send({ token: TOKEN('c') })
      .expect(200);
    await http(app).delete('/api/v1/me/push-token').set(auth(t2)).expect(204);
    expect(await prisma.pushToken.count({ where: { token: TOKEN('c') } })).toBe(0);
  });
});
