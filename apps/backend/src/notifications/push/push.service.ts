import { Injectable, Logger } from '@nestjs/common';
import type { AccessContext } from '../../access/access-context';
import { ApiError } from '../../common/api-error';
import { PrismaService } from '../../database/prisma.service';
import { FcmClient } from './fcm.client';

/** Vercel (fluid) par response ke baad bhi kaam poora hone de; local server par seedha chalta hai */
function keepAlive(p: Promise<unknown>): void {
  const ctx = (globalThis as Record<symbol, unknown>)[Symbol.for('@vercel/request-context')] as
    { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined;
  ctx?.get?.()?.waitUntil?.(p);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Phone push (FCM). In-app notification rows caller ke transaction mein bante hain; push
 * commit ke BAAD jaata hai: event row bahar se dikhne tak ruk kar (rollback = event kabhi
 * nahi dikhta = koi push nahi). Sirf chalu mobile session wale device par.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly fcm: FcmClient,
  ) {}

  get enabled(): boolean {
    return this.fcm.enabled;
  }

  /** App login ke baad / token badalne par. Token is session ke device se judta hai. */
  async register(ctx: AccessContext, token: string): Promise<{ enabled: boolean }> {
    const s = await this.prisma.authSession.findUnique({
      where: { id: ctx.sessionId },
      select: { deviceId: true, userId: true },
    });
    if (!s || s.userId !== ctx.userId || !s.deviceId) {
      throw ApiError.unprocessable('NO_DEVICE', 'Push works only in the mobile app');
    }
    const deviceId = s.deviceId;
    await this.prisma.$transaction([
      // Ek device = ek token (naya aaya toh purana hatao); token kisi aur device par tha toh shift
      this.prisma.pushToken.deleteMany({ where: { deviceId, token: { not: token } } }),
      this.prisma.pushToken.upsert({
        where: { token },
        create: { deviceId, token, provider: 'fcm' },
        update: { deviceId },
      }),
    ]);
    return { enabled: this.enabled };
  }

  /** Logout: is device par ab push nahi */
  async unregister(ctx: AccessContext): Promise<void> {
    const s = await this.prisma.authSession.findUnique({
      where: { id: ctx.sessionId },
      select: { deviceId: true, userId: true },
    });
    if (s?.deviceId && s.userId === ctx.userId) {
      await this.prisma.pushToken.deleteMany({ where: { deviceId: s.deviceId } });
    }
  }

  /** NotificationsService.send ke baad (transaction ke andar se) */
  afterCommit(eventId: string): void {
    if (!this.enabled) return;
    const job = this.dispatch(eventId).catch((e: Error) =>
      this.logger.warn(`Push for event ${eventId} failed: ${e.message}`),
    );
    keepAlive(job);
  }

  async dispatch(eventId: string): Promise<number> {
    // Commit ka intezaar (max ~6 sec). Rollback hua toh event kabhi nahi milega.
    let found = false;
    for (const wait of [150, 400, 800, 1500, 3000]) {
      await sleep(wait);
      found = !!(await this.prisma.notificationEvent.findUnique({
        where: { id: eventId },
        select: { id: true },
      }));
      if (found) break;
    }
    if (!found) return 0;

    const rows = await this.prisma.notification.findMany({
      where: { eventId },
      select: { id: true, userId: true, title: true, body: true, data: true },
    });
    if (!rows.length) return 0;
    // User ne is category ka phone push band kiya ho toh sirf in-app (system hamesha)
    const category = (rows[0].data as { category?: string } | null)?.category;
    let users = rows.map((r) => r.userId);
    if (category && category !== 'system') {
      const off = await this.prisma.notificationPreference.findMany({
        where: {
          userId: { in: users },
          channel: 'push',
          category: category as never,
          enabled: false,
        },
        select: { userId: true },
      });
      const skip = new Set(off.map((o) => o.userId));
      users = users.filter((u) => !skip.has(u));
      if (!users.length) return 0;
    }
    const now = new Date();
    const tokens = await this.prisma.pushToken.findMany({
      where: {
        device: {
          userId: { in: users },
          // Sirf jis device par abhi login hai (logout / doosre phone par login = push band)
          sessions: { some: { revokedAt: null, expiresAt: { gt: now } } },
        },
      },
      select: { id: true, token: true, device: { select: { userId: true } } },
    });
    const byUser = new Map(rows.map((r) => [r.userId, r]));
    let sent = 0;
    const dead: string[] = [];
    await Promise.all(
      tokens.map(async (t) => {
        const n = byUser.get(t.device.userId);
        if (!n) return;
        const data: Record<string, string> = { notificationId: n.id };
        for (const [k, v] of Object.entries((n.data as Record<string, unknown> | null) ?? {})) {
          if (typeof v === 'string') data[k] = v;
        }
        const r = await this.fcm.send(t.token, { title: n.title, body: n.body, data });
        if (r === 'ok') sent += 1;
        else if (r === 'invalid') dead.push(t.id);
      }),
    );
    if (dead.length) await this.prisma.pushToken.deleteMany({ where: { id: { in: dead } } });
    return sent;
  }
}
