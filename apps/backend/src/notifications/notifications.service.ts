import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type {
  NotificationCategory,
  NotificationChannel,
  NotificationType,
  Prisma,
} from '../generated/prisma/client';
import type { RoleKey } from '../access/permission-catalog';
import { branchIdsWhere, branchScopeDenied, inScope } from '../access/scope';
import { TEMPLATES, type TemplateKey, type TemplateVars } from './notification-templates';
import { PushService } from './push/push.service';
import type {
  NotificationEventQueryDto,
  NotificationListQueryDto,
  PreferenceItemDto,
} from './notifications.dto';

type Tx = Prisma.TransactionClient;

export const CHANNELS: NotificationChannel[] = ['in_app', 'push', 'sms', 'email'];
/** User opt-out kar sakta hai. `system` (security, backup) hamesha jaata hai, isliye list mein nahi */
export const CATEGORIES: NotificationCategory[] = [
  'fees',
  'finance',
  'academics',
  'attendance',
  'announcements',
];

/** Kisko bhejna hai: seedha users, ya roles (branch ke hisaab se server par resolve) */
export type Recipients = { userIds: string[] } | { roles: RoleKey[] };

export interface SendInput<K extends TemplateKey> {
  template: K;
  vars: TemplateVars<K>;
  instituteId: string;
  /**
   * Maamla kis branch ka hai. `roles` ke saath: sirf is branch ke role holders + Super Admin.
   * NULL / na diya = institute-wide.
   */
  branchId?: string | null;
  to: Recipients;
  /** App ke liye ids (route, entity id). Koi secret / personal data nahi */
  data?: Record<string, string>;
  excludeUserId?: string;
  /**
   * Scheduler reminders: yeh key pehle use ho chuki ho to kuch nahi bhejta (0 return).
   * Do scheduler ek saath na chalein, iske liye job runner advisory lock leta hai.
   */
  dedupeKey?: string;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Phase 10 notification foundation: PostgreSQL in-app + phone push (FCM, commit ke baad).
 * Har `send` ek `notification_events` row likhta hai (delivery log). Sab kuch caller ke
 * transaction mein: business action fail = notification bhi nahi.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  async send<K extends TemplateKey>(tx: Tx, input: SendInput<K>): Promise<number> {
    const tpl = TEMPLATES[input.template] as unknown as {
      category: NotificationCategory;
      type: NotificationType;
      title: (v: Record<string, string>) => string;
      body: (v: Record<string, string>) => string;
    };
    const vars = input.vars as Record<string, string>;
    const branchId = input.branchId ?? null;
    if (input.dedupeKey) {
      const seen = await tx.notificationEvent.findUnique({
        where: { dedupeKey: input.dedupeKey },
        select: { id: true },
      });
      if (seen) return 0;
    }

    const targeted =
      'roles' in input.to
        ? await this.resolveRoles(tx, input.instituteId, input.to.roles, branchId)
        : await this.sameInstitute(tx, input.instituteId, input.to.userIds);
    const ids = targeted.filter((id) => id !== input.excludeUserId);

    let to = ids;
    if (ids.length && tpl.category !== 'system') {
      const off = await tx.notificationPreference.findMany({
        where: { userId: { in: ids }, channel: 'in_app', category: tpl.category, enabled: false },
        select: { userId: true },
      });
      const skip = new Set(off.map((o) => o.userId));
      to = ids.filter((id) => !skip.has(id));
    }

    const event = await tx.notificationEvent.create({
      data: {
        instituteId: input.instituteId,
        branchId,
        templateKey: input.template,
        category: tpl.category,
        audience:
          'roles' in input.to
            ? { roles: input.to.roles, ...(input.data ?? {}) }
            : { users: ids.length, ...(input.data ?? {}) },
        recipients: to.length,
        skipped: ids.length - to.length,
        status: to.length ? 'delivered' : 'no_recipients',
        dedupeKey: input.dedupeKey ?? null,
      },
      select: { id: true },
    });
    if (!to.length) return 0;

    const title = clip(tpl.title(vars), 200);
    const body = clip(tpl.body(vars), 1000);
    await tx.notification.createMany({
      data: to.map((userId) => ({
        instituteId: input.instituteId,
        branchId,
        userId,
        type: tpl.type,
        templateKey: input.template,
        eventId: event.id,
        title,
        body,
        data: { category: tpl.category, ...(input.data ?? {}) },
      })),
    });
    this.push.afterCommit(event.id);
    return to.length;
  }

  /** Diye gaye ids mein se sirf isi institute ke active users (tenant isolation) */
  private async sameInstitute(tx: Tx, instituteId: string, userIds: string[]) {
    const ids = [...new Set(userIds)].filter(Boolean);
    if (!ids.length) return [];
    const rows = await tx.user.findMany({
      where: { id: { in: ids }, instituteId, deletedAt: null, status: 'active' },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  /**
   * Roles -> users, branch isolation ke saath:
   *  - super_admin: hamesha (poore institute ka admin)
   *  - baaki staff roles: branch diya ho to SIRF us branch ka role holder
   *  - student: branch diya ho to home branch ya us branch ke batch mein active enrollment
   * (Purana filter `branchId = X OR NULL` students ko saari branches mein pahuncha deta - fix.)
   */
  async resolveRoles(
    tx: Tx,
    instituteId: string,
    roles: RoleKey[],
    branchId: string | null,
  ): Promise<string[]> {
    const out = new Set<string>();
    const activeUser = { deletedAt: null, status: 'active' as const };
    const roleIn = (keys: string[]) => ({
      key: { in: keys },
      OR: [{ instituteId: null }, { instituteId }],
    });

    const staff = roles.filter((r) => r !== 'student');
    if (staff.length) {
      const holders = await tx.userRole.findMany({
        where: {
          instituteId,
          user: activeUser,
          ...(branchId
            ? {
                OR: [
                  { role: roleIn(staff), branchId },
                  ...(staff.includes('super_admin')
                    ? [{ role: roleIn(['super_admin']), branchId: null }]
                    : []),
                ],
              }
            : { role: roleIn(staff) }),
        },
        select: { userId: true },
      });
      holders.forEach((h) => out.add(h.userId));
    }

    if (roles.includes('student')) {
      const students = await tx.studentProfile.findMany({
        where: {
          instituteId,
          deletedAt: null,
          user: activeUser,
          ...(branchId
            ? {
                OR: [
                  { homeBranchId: branchId },
                  { enrollments: { some: { branchId, status: 'active' } } },
                ],
              }
            : {}),
        },
        select: { userId: true },
      });
      students.forEach((s) => out.add(s.userId));
    }
    return [...out];
  }

  // ------------------------------------------------------------------ delivery log (admin)

  /** SA: saari branches (+ institute-wide). BA: sirf apni branch ke events */
  async events(ctx: AccessContext, q: NotificationEventQueryDto) {
    if (q.branchId && !inScope(ctx, q.branchId)) throw branchScopeDenied();
    const scope = branchIdsWhere(ctx);
    const where: Prisma.NotificationEventWhereInput = {
      instituteId: ctx.instituteId,
      ...(q.branchId ? { branchId: q.branchId } : scope ? { branchId: scope } : {}),
      ...(q.template ? { templateKey: q.template } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to
        ? {
            createdAt: {
              ...(q.from ? { gte: new Date(q.from) } : {}),
              ...(q.to ? { lt: new Date(new Date(q.to).getTime() + 86_400_000) } : {}),
            },
          }
        : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.notificationEvent.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.notificationEvent.count({ where }),
    ]);
    const names = await this.prisma.branch.findMany({
      where: { instituteId: ctx.instituteId },
      select: { id: true, name: true },
    });
    const bn = new Map(names.map((b) => [b.id, b.name]));
    return paged(
      rows.map((r) => ({
        id: r.id,
        template: r.templateKey,
        category: r.category,
        branchId: r.branchId,
        branchName: r.branchId ? (bn.get(r.branchId) ?? null) : null,
        audience: r.audience,
        recipients: r.recipients,
        skipped: r.skipped,
        status: r.status,
        error: r.error,
        createdAt: r.createdAt,
      })),
      total,
      q,
    );
  }

  async list(ctx: AccessContext, q: NotificationListQueryDto) {
    const where: Prisma.NotificationWhereInput = {
      userId: ctx.userId,
      ...(q.unread ? { readAt: null } : {}),
    };
    const [rows, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          title: true,
          body: true,
          data: true,
          readAt: true,
          createdAt: true,
        },
        ...skipTake(q),
      }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId: ctx.userId, readAt: null } }),
    ]);
    return { ...paged(rows, total, q), unreadCount: unread };
  }

  async unreadCount(ctx: AccessContext) {
    return this.prisma.notification.count({ where: { userId: ctx.userId, readAt: null } });
  }

  /** Sirf apni notification (doosre ki = 404) */
  async markRead(ctx: AccessContext, id: string) {
    const r = await this.prisma.notification.updateMany({
      where: { id, userId: ctx.userId },
      data: { readAt: new Date() },
    });
    if (r.count === 0) throw ApiError.notFound('Notification not found');
  }

  async markAllRead(ctx: AccessContext) {
    const r = await this.prisma.notification.updateMany({
      where: { userId: ctx.userId, readAt: null },
      data: { readAt: new Date() },
    });
    return r.count;
  }

  async preferences(ctx: AccessContext) {
    const rows = await this.prisma.notificationPreference.findMany({
      where: { userId: ctx.userId },
      select: { channel: true, category: true, enabled: true },
    });
    const m = new Map(rows.map((r) => [`${r.channel}:${r.category}`, r.enabled]));
    return CHANNELS.flatMap((channel) =>
      CATEGORIES.map((category) => ({
        channel,
        category,
        enabled: m.get(`${channel}:${category}`) ?? true,
        delivered: channel === 'in_app' || (channel === 'push' && this.push.enabled),
      })),
    );
  }

  async setPreferences(ctx: AccessContext, items: PreferenceItemDto[]) {
    await this.prisma.$transaction(
      items.map((i) =>
        this.prisma.notificationPreference.upsert({
          where: {
            userId_channel_category: {
              userId: ctx.userId,
              channel: i.channel,
              category: i.category,
            },
          },
          create: {
            userId: ctx.userId,
            channel: i.channel,
            category: i.category,
            enabled: i.enabled,
          },
          update: { enabled: i.enabled },
        }),
      ),
    );
    return this.preferences(ctx);
  }
}
