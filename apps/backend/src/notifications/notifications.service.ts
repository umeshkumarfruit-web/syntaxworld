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
import type { NotificationListQueryDto, PreferenceItemDto } from './notifications.dto';

type Tx = Prisma.TransactionClient;

export const CHANNELS: NotificationChannel[] = ['in_app', 'push', 'sms', 'email'];
export const CATEGORIES: NotificationCategory[] = [
  'fees',
  'academics',
  'attendance',
  'announcements',
];

/**
 * In-app notifications. Push / SMS / email delivery abhi nahi (baad ke phase mein);
 * preferences abhi se save hoti hain.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Institute ke un users ko notification jinke paas yeh role hai (branchId diya ho toh
   * SA + us branch ke role wale). Jinhone in_app band kiya hai unhe nahi.
   */
  async notifyRoles(
    tx: Tx,
    input: {
      instituteId: string;
      roles: string[];
      branchId?: string | null;
      category: NotificationCategory;
      type?: NotificationType;
      title: string;
      body: string;
      data?: Record<string, string>;
      excludeUserId?: string;
    },
  ) {
    const holders = await tx.userRole.findMany({
      where: {
        instituteId: input.instituteId,
        role: { key: { in: input.roles } },
        user: { deletedAt: null, status: 'active' },
        ...(input.branchId ? { OR: [{ branchId: null }, { branchId: input.branchId }] } : {}),
      },
      select: { userId: true },
    });
    return this.notifyUsers(tx, { ...input, userIds: holders.map((h) => h.userId) });
  }

  /** Diye gaye users ko in-app notification (opt-out wale chhod kar) */
  async notifyUsers(
    tx: Tx,
    input: {
      userIds: string[];
      category: NotificationCategory;
      type?: NotificationType;
      title: string;
      body: string;
      data?: Record<string, string>;
      excludeUserId?: string;
    },
  ) {
    const ids = [...new Set(input.userIds)].filter((id) => id !== input.excludeUserId);
    if (!ids.length) return 0;
    const off = await tx.notificationPreference.findMany({
      where: { userId: { in: ids }, channel: 'in_app', category: input.category, enabled: false },
      select: { userId: true },
    });
    const skip = new Set(off.map((o) => o.userId));
    const to = ids.filter((id) => !skip.has(id));
    if (!to.length) return 0;
    await tx.notification.createMany({
      data: to.map((userId) => ({
        userId,
        type: input.type ?? 'general',
        title: input.title,
        body: input.body,
        data: { category: input.category, ...(input.data ?? {}) },
      })),
    });
    return to.length;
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
        delivered: channel === 'in_app',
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
