import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { hasRole } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere, inScope } from '../access/scope';
import { STAFF_ROLE_KEYS } from '../attendance/attendance.service';
import { AuditService } from '../audit/audit.service';
import { activeAssignmentWhere, batchScopeWhere } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { localYmd } from '../fees/local-time';
import { parseYmd } from '../fees/money';
import type { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AnnouncementQueryDto,
  CreateAnnouncementDto,
  CreateHolidayDto,
  HolidayQueryDto,
  UpdateAnnouncementDto,
  UpdateHolidayDto,
} from './operations.dto';

type Tx = Prisma.TransactionClient;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

const ANN_SELECT = {
  id: true,
  scope: true,
  audience: true,
  title: true,
  body: true,
  publishAt: true,
  createdAt: true,
  createdById: true,
  branch: { select: { id: true, code: true, name: true } },
  batch: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, email: true, phone: true } },
} satisfies Prisma.AnnouncementSelect;

/**
 * Holidays: institute-wide (branchId NULL, sirf SA) ya branch ki.
 * Announcements: institute / branch / batch; audience all|students|staff; schedule (publishAt).
 * Turant wale par in-app notification; scheduled wale feed mein apne time par dikhte hain
 * (push/SMS delivery abhi nahi - Phase 10).
 */
@Injectable()
export class HolidaysAnnouncementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notify: NotificationsService,
  ) {}

  private async tz(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: { timezone: true },
    });
    return s?.timezone ?? 'Asia/Kolkata';
  }

  private async branch(ctx: AccessContext, id: string) {
    const b = await this.prisma.branch.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, instituteId: true },
    });
    assertBranchInScope(ctx, b);
    return b;
  }

  /** User ki branches: staff role branches + student home branch / enrolled batch branches */
  private async myBranchIds(ctx: AccessContext): Promise<string[] | undefined> {
    if (ctx.branchScope === 'all') return undefined;
    const ids = new Set(ctx.branchScope);
    if (hasRole(ctx, 'student')) {
      const s = await this.prisma.studentProfile.findUnique({
        where: { userId: ctx.userId },
        select: {
          homeBranchId: true,
          enrollments: { where: { status: 'active' }, select: { branchId: true } },
        },
      });
      if (s) {
        ids.add(s.homeBranchId);
        s.enrollments.forEach((e) => ids.add(e.branchId));
      }
    }
    return [...ids];
  }

  // ================================================================ holidays

  async listHolidays(ctx: AccessContext, q: HolidayQueryDto) {
    if (q.branchId && ctx.permissions.has('holidays.manage')) await this.branch(ctx, q.branchId);
    const mine = q.branchId ? [q.branchId] : await this.myBranchIds(ctx);
    const rows = await this.prisma.holiday.findMany({
      where: {
        instituteId: ctx.instituteId,
        ...(mine ? { OR: [{ branchId: null }, { branchId: { in: mine } }] } : {}),
        ...(q.from || q.to
          ? {
              holidayDate: {
                ...(q.from ? { gte: parseYmd(q.from) } : {}),
                ...(q.to ? { lte: parseYmd(q.to) } : {}),
              },
            }
          : {}),
      },
      select: {
        id: true,
        holidayDate: true,
        title: true,
        createdAt: true,
        branch: { select: { id: true, code: true, name: true } },
      },
      orderBy: { holidayDate: 'asc' },
      take: 400,
    });
    return rows.map((h) => ({ ...h, holidayDate: ymd(h.holidayDate) }));
  }

  async createHoliday(ctx: AccessContext, dto: CreateHolidayDto, rid?: string) {
    if (!dto.branchId && ctx.branchScope !== 'all') {
      throw ApiError.forbidden('Only a Super Admin can create an institute-wide holiday');
    }
    if (dto.branchId) await this.branch(ctx, dto.branchId);
    const dup = await this.prisma.holiday.findFirst({
      where: {
        instituteId: ctx.instituteId,
        holidayDate: parseYmd(dto.date),
        branchId: dto.branchId ?? null,
      },
      select: { id: true },
    });
    if (dup) throw ApiError.conflict('HOLIDAY_EXISTS', 'A holiday already exists on this date');
    const id = await this.prisma.$transaction(async (tx) => {
      const h = await tx.holiday.create({
        data: {
          instituteId: ctx.instituteId,
          branchId: dto.branchId ?? null,
          holidayDate: parseYmd(dto.date),
          title: dto.title,
        },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: 'holiday.created',
          entityType: 'holiday',
          entityId: h.id,
          instituteId: ctx.instituteId,
          branchId: dto.branchId ?? null,
          actorUserId: ctx.userId,
          after: { date: dto.date, title: dto.title },
          requestId: rid,
        },
        tx,
      );
      return h.id;
    });
    return (await this.listHolidays(ctx, { from: dto.date, to: dto.date })).find(
      (h) => h.id === id,
    );
  }

  private async holidayInScope(ctx: AccessContext, id: string) {
    const h = await this.prisma.holiday.findFirst({
      where: { id, instituteId: ctx.instituteId },
      select: { id: true, branchId: true, holidayDate: true, title: true },
    });
    if (!h || (h.branchId && !inScope(ctx, h.branchId)))
      throw ApiError.notFound('Holiday not found');
    if (!h.branchId && ctx.branchScope !== 'all') {
      throw ApiError.forbidden('Institute-wide holidays are managed by the Super Admin');
    }
    return h;
  }

  async updateHoliday(ctx: AccessContext, id: string, dto: UpdateHolidayDto, rid?: string) {
    const h = await this.holidayInScope(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.holiday.update({
        where: { id },
        data: { title: dto.title, holidayDate: dto.date ? parseYmd(dto.date) : undefined },
      });
      await this.audit.log(
        {
          action: 'holiday.updated',
          entityType: 'holiday',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: h.branchId,
          actorUserId: ctx.userId,
          before: { date: ymd(h.holidayDate), title: h.title },
          after: { date: dto.date, title: dto.title },
          requestId: rid,
        },
        tx,
      );
    });
  }

  async deleteHoliday(ctx: AccessContext, id: string, rid?: string) {
    const h = await this.holidayInScope(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.holiday.delete({ where: { id } });
      await this.audit.log(
        {
          action: 'holiday.deleted',
          entityType: 'holiday',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: h.branchId,
          actorUserId: ctx.userId,
          before: { date: ymd(h.holidayDate), title: h.title },
          requestId: rid,
        },
        tx,
      );
    });
  }

  // ================================================================ announcements

  private manageWhere(ctx: AccessContext): Prisma.AnnouncementWhereInput {
    const base: Prisma.AnnouncementWhereInput = { instituteId: ctx.instituteId, deletedAt: null };
    if (ctx.branchScope === 'all') return base;
    if (ctx.permissions.has('batches.update')) {
      const ids = branchIdsWhere(ctx);
      return { ...base, OR: [{ scope: 'institute' }, { branchId: ids }] };
    }
    // trainer: apne banaye + assigned batches wale
    return { ...base, OR: [{ createdById: ctx.userId }, { batch: batchScopeWhere(ctx) }] };
  }

  async listAnnouncements(ctx: AccessContext, q: AnnouncementQueryDto) {
    if (q.branchId) await this.branch(ctx, q.branchId);
    const now = new Date();
    const where: Prisma.AnnouncementWhereInput = {
      AND: [
        this.manageWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.batchId ? { batchId: q.batchId } : {},
        q.status === 'published' ? { publishAt: { lte: now } } : {},
        q.status === 'scheduled' ? { publishAt: { gt: now } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.announcement.findMany({
        where,
        select: ANN_SELECT,
        orderBy: { publishAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.announcement.count({ where }),
    ]);
    return paged(
      rows.map((a) => ({ ...a, published: a.publishAt <= now, canManage: this.canManage(ctx, a) })),
      total,
      q,
    );
  }

  private canManage(
    ctx: AccessContext,
    a: { scope: string; createdById: string; branch: { id: string } | null },
  ): boolean {
    if (ctx.branchScope === 'all') return true;
    if (a.scope === 'institute') return false;
    if (ctx.permissions.has('batches.update')) return !!a.branch && inScope(ctx, a.branch.id);
    return a.createdById === ctx.userId;
  }

  async createAnnouncement(ctx: AccessContext, dto: CreateAnnouncementDto, rid?: string) {
    const isAdmin = ctx.permissions.has('batches.update');
    let branchId: string | null = null;
    let batchId: string | null = null;
    if (dto.scope === 'institute') {
      if (ctx.branchScope !== 'all')
        throw ApiError.forbidden('Only a Super Admin can announce to the whole institute');
    } else if (dto.scope === 'branch') {
      if (!isAdmin) throw ApiError.forbidden('Trainers can announce only to their batches');
      if (!dto.branchId) throw ApiError.unprocessable('BRANCH_REQUIRED', 'branchId is required');
      branchId = (await this.branch(ctx, dto.branchId)).id;
    } else {
      if (!dto.batchId) throw ApiError.unprocessable('BATCH_REQUIRED', 'batchId is required');
      const b = await this.prisma.batch.findFirst({
        where: { AND: [batchScopeWhere(ctx), { id: dto.batchId }] },
        select: { id: true, branchId: true },
      });
      if (!b) throw ApiError.notFound('Batch not found');
      batchId = b.id;
      branchId = b.branchId;
    }
    const now = new Date();
    const publishAt = dto.publishAt ? new Date(dto.publishAt) : now;
    if (publishAt.getTime() < now.getTime() - 60_000) {
      throw ApiError.unprocessable('PAST_SCHEDULE', 'Schedule time is in the past');
    }
    if (publishAt.getTime() > now.getTime() + 90 * 86_400_000) {
      throw ApiError.unprocessable('SCHEDULE_TOO_FAR', 'Schedule within 90 days');
    }
    const audience = dto.audience ?? 'all';
    let notified = 0;
    const id = await this.prisma.$transaction(async (tx) => {
      const a = await tx.announcement.create({
        data: {
          instituteId: ctx.instituteId,
          scope: dto.scope,
          audience,
          branchId,
          batchId,
          title: dto.title,
          body: dto.body,
          publishAt,
          notifiedAt: publishAt <= now ? now : null,
          createdById: ctx.userId,
        },
        select: { id: true },
      });
      if (publishAt <= now) {
        notified = await this.notifyAnnouncement(tx, {
          id: a.id,
          instituteId: ctx.instituteId,
          scope: dto.scope,
          audience,
          branchId,
          batchId,
          title: dto.title,
          body: dto.body,
          createdById: ctx.userId,
        });
      }
      await this.audit.log(
        {
          action: 'announcement.created',
          entityType: 'announcement',
          entityId: a.id,
          instituteId: ctx.instituteId,
          branchId,
          actorUserId: ctx.userId,
          after: {
            title: dto.title,
            scope: dto.scope,
            audience,
            batchId,
            publishAt: publishAt.toISOString(),
          },
          requestId: rid,
        },
        tx,
      );
      return a.id;
    });
    const a = await this.prisma.announcement.findUniqueOrThrow({
      where: { id },
      select: ANN_SELECT,
    });
    return { ...a, published: a.publishAt <= new Date(), notified };
  }

  private async notifyAnnouncement(
    tx: Tx,
    a: {
      id: string;
      instituteId: string;
      scope: string;
      audience: string;
      branchId: string | null;
      batchId: string | null;
      title: string;
      body: string;
      createdById: string;
    },
  ) {
    const users = await this.recipients(
      tx,
      a.instituteId,
      a.scope,
      a.audience,
      a.branchId,
      a.batchId,
    );
    return this.notify.send(tx, {
      template: 'announcement.new',
      vars: { title: a.title, body: a.body.slice(0, 280) },
      instituteId: a.instituteId,
      branchId: a.branchId,
      to: { userIds: users },
      data: { announcementId: a.id },
      excludeUserId: a.createdById,
    });
  }

  /**
   * Scheduler (har minute): jin scheduled announcements ka time aa gaya unka notification.
   * `notifiedAt` claim (updateMany ... notifiedAt: null) se ek announcement ek hi baar jaata hai.
   */
  async publishDue(now = new Date()): Promise<number> {
    const due = await this.prisma.announcement.findMany({
      where: { notifiedAt: null, deletedAt: null, publishAt: { lte: now } },
      select: {
        id: true,
        instituteId: true,
        scope: true,
        audience: true,
        branchId: true,
        batchId: true,
        title: true,
        body: true,
        createdById: true,
      },
      orderBy: { publishAt: 'asc' },
      take: 200,
    });
    let done = 0;
    for (const a of due) {
      await this.prisma.$transaction(async (tx) => {
        const claimed = await tx.announcement.updateMany({
          where: { id: a.id, notifiedAt: null },
          data: { notifiedAt: now },
        });
        if (!claimed.count) return;
        await this.notifyAnnouncement(tx, a);
        done++;
      });
    }
    return done;
  }

  /** Kis-kis ko in-app notification jayegi */
  private async recipients(
    tx: Tx,
    instituteId: string,
    scope: string,
    audience: string,
    branchId: string | null,
    batchId: string | null,
  ): Promise<string[]> {
    const ids: string[] = [];
    const activeUser = { deletedAt: null, status: 'active' as const };
    if (audience !== 'staff') {
      const where: Prisma.StudentProfileWhereInput = {
        instituteId,
        deletedAt: null,
        user: activeUser,
      };
      if (scope === 'branch') {
        where.OR = [
          { homeBranchId: branchId! },
          { enrollments: { some: { branchId: branchId!, status: 'active' } } },
        ];
      }
      if (scope === 'batch') where.enrollments = { some: { batchId: batchId!, status: 'active' } };
      const s = await tx.studentProfile.findMany({ where, select: { userId: true }, take: 5000 });
      ids.push(...s.map((x) => x.userId));
    }
    if (audience !== 'students') {
      if (scope === 'batch') {
        const t = await tx.trainerAssignment.findMany({
          where: {
            batchId: batchId!,
            OR: [
              { toDate: null },
              { toDate: { gte: parseYmd(new Date().toISOString().slice(0, 10)) } },
            ],
          },
          select: { trainerId: true },
        });
        ids.push(...t.map((x) => x.trainerId));
      } else {
        const r = await tx.userRole.findMany({
          where: {
            instituteId,
            user: activeUser,
            role: { key: { in: STAFF_ROLE_KEYS } },
            ...(scope === 'branch' ? { branchId } : {}),
          },
          select: { userId: true },
        });
        ids.push(...r.map((x) => x.userId));
      }
    }
    return ids;
  }

  private async annForManage(ctx: AccessContext, id: string) {
    const a = await this.prisma.announcement.findFirst({
      where: { AND: [this.manageWhere(ctx), { id }] },
      select: ANN_SELECT,
    });
    if (!a) throw ApiError.notFound('Announcement not found');
    if (!this.canManage(ctx, a)) throw ApiError.forbidden('You cannot change this announcement');
    return a;
  }

  async updateAnnouncement(
    ctx: AccessContext,
    id: string,
    dto: UpdateAnnouncementDto,
    rid?: string,
  ) {
    const a = await this.annForManage(ctx, id);
    const now = new Date();
    if (dto.publishAt) {
      if (a.publishAt <= now) {
        throw ApiError.unprocessable(
          'ALREADY_PUBLISHED',
          'Published announcements cannot be rescheduled',
        );
      }
      const p = new Date(dto.publishAt);
      if (p.getTime() < now.getTime() - 60_000)
        throw ApiError.unprocessable('PAST_SCHEDULE', 'Schedule time is in the past');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.announcement.update({
        where: { id },
        data: {
          title: dto.title,
          body: dto.body,
          publishAt: dto.publishAt ? new Date(dto.publishAt) : undefined,
        },
      });
      await this.audit.log(
        {
          action: 'announcement.updated',
          entityType: 'announcement',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: a.branch?.id ?? null,
          actorUserId: ctx.userId,
          before: { title: a.title, body: a.body, publishAt: a.publishAt.toISOString() },
          after: { title: dto.title, body: dto.body, publishAt: dto.publishAt },
          requestId: rid,
        },
        tx,
      );
    });
    return this.prisma.announcement.findUniqueOrThrow({ where: { id }, select: ANN_SELECT });
  }

  async deleteAnnouncement(ctx: AccessContext, id: string, rid?: string) {
    const a = await this.annForManage(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.announcement.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.log(
        {
          action: 'announcement.deleted',
          entityType: 'announcement',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: a.branch?.id ?? null,
          actorUserId: ctx.userId,
          before: { title: a.title },
          requestId: rid,
        },
        tx,
      );
    });
  }

  /** Logged-in user ki feed: published + uske liye relevant */
  async feed(ctx: AccessContext, q: AnnouncementQueryDto) {
    const isStudent = hasRole(ctx, 'student');
    const isStaff = ctx.roles.some(
      (r) => r.key === 'super_admin' || STAFF_ROLE_KEYS.includes(r.key),
    );
    const audiences = ['all', ...(isStudent ? ['students'] : []), ...(isStaff ? ['staff'] : [])];
    const branches = await this.myBranchIds(ctx);
    const or: Prisma.AnnouncementWhereInput[] = [{ scope: 'institute' }];
    if (branches) {
      or.push({ scope: 'branch', branchId: { in: branches } });
      const batchIds = new Set<string>();
      if (isStudent) {
        const e = await this.prisma.studentEnrollment.findMany({
          where: { studentId: ctx.userId, status: 'active' },
          select: { batchId: true },
        });
        e.forEach((x) => batchIds.add(x.batchId));
      }
      if (hasRole(ctx, 'trainer')) {
        const t = await this.prisma.trainerAssignment.findMany({
          where: activeAssignmentWhere(ctx.userId),
          select: { batchId: true },
        });
        t.forEach((x) => batchIds.add(x.batchId));
      }
      // BA etc: apni branch ke batches
      or.push({
        scope: 'batch',
        OR: [
          { batchId: { in: [...batchIds] } },
          ...(isStaff ? [{ branchId: { in: [...ctx.branchScope] } }] : []),
        ],
      });
    } else {
      or.push({ scope: { in: ['branch', 'batch'] } });
    }
    const where: Prisma.AnnouncementWhereInput = {
      instituteId: ctx.instituteId,
      deletedAt: null,
      publishAt: { lte: new Date() },
      audience: { in: audiences as ('all' | 'students' | 'staff')[] },
      OR: or,
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.announcement.findMany({
        where,
        select: {
          id: true,
          scope: true,
          title: true,
          body: true,
          publishAt: true,
          branch: { select: { code: true } },
          batch: { select: { code: true, name: true } },
        },
        orderBy: { publishAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.announcement.count({ where }),
    ]);
    return paged(rows, total, q);
  }

  /** Dashboard: aage ki holidays (aaj se) */
  async upcomingHolidays(ctx: AccessContext, branchId?: string) {
    const today = localYmd(await this.tz(ctx.instituteId));
    return (await this.listHolidays(ctx, { branchId, from: today })).slice(0, 10);
  }
}
