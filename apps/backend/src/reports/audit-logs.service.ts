import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { hasRole } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { assertBranchInScope } from '../access/scope';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { localDayRange } from '../fees/local-time';
import type { AuditListQueryDto } from './reports.dto';

/** Ek file mein itni entries tak */
export const EXPORT_MAX = 20_000;

/** "Kuch hataya / radd kiya" wali activity ke action endings */
export const DELETION_SUFFIXES = [
  '.deleted',
  '.purged',
  '.voided',
  '.removed',
  '.cancelled',
  '.rejected',
  '.blocked',
  '.deactivated',
  '.trainer_removed',
  '.document_removed',
];

const SECRET_KEY = /pass(word)?|token|secret|hash|otp|cvv|card/i;

/** before/after JSON se secret jaisi keys hata do (gehraai tak) */
export function redact(v: unknown, depth = 0): unknown {
  if (v === null || typeof v !== 'object' || depth > 6) return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) ? '[redacted]' : redact(x, depth + 1);
  }
  return out;
}

/**
 * Audit logs padhna (sirf padhna; audit log kabhi edit/delete nahi hota).
 * SA: poora institute · BA: sirf apni branch ke logs (branch-less institute logs nahi).
 */
@Injectable()
export class AuditLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Filters -> where (list aur export dono isi se) */
  private async whereFor(
    ctx: AccessContext,
    q: Omit<AuditListQueryDto, 'page' | 'pageSize'>,
  ): Promise<Prisma.AuditLogWhereInput> {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({
        where: { id: q.branchId, instituteId: ctx.instituteId },
        select: { id: true, instituteId: true },
      });
      assertBranchInScope(ctx, b);
    }
    const tz =
      (
        await this.prisma.instituteSettings.findUnique({
          where: { instituteId: ctx.instituteId },
          select: { timezone: true },
        })
      )?.timezone ?? 'Asia/Kolkata';
    const createdAt: Prisma.DateTimeFilter = {};
    if (q.from) createdAt.gte = localDayRange(tz, q.from).start;
    if (q.to) createdAt.lt = localDayRange(tz, q.to).end;

    const where: Prisma.AuditLogWhereInput = {
      instituteId: ctx.instituteId,
      AND: [
        ctx.branchScope === 'all' ? {} : { branchId: { in: [...ctx.branchScope] } },
        q.branchId ? { branchId: q.branchId } : {},
        q.actorUserId ? { actorUserId: q.actorUserId } : {},
        q.action ? { action: { startsWith: q.action } } : {},
        q.entityType ? { entityType: q.entityType } : {},
        q.entityId ? { entityId: q.entityId } : {},
        q.from || q.to ? { createdAt } : {},
        q.deletions ? { OR: DELETION_SUFFIXES.map((x) => ({ action: { endsWith: x } })) } : {},
      ],
    };
    return where;
  }

  async list(ctx: AccessContext, q: AuditListQueryDto) {
    const where = await this.whereFor(ctx, q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return paged(await this.decorate(ctx, rows), total, q);
  }

  private async decorate(
    ctx: AccessContext,
    rows: Awaited<ReturnType<PrismaService['auditLog']['findMany']>>,
  ) {
    const userIds = [...new Set(rows.map((r) => r.actorUserId).filter((x): x is string => !!x))];
    const branchIds = [...new Set(rows.map((r) => r.branchId).filter((x): x is string => !!x))];
    const [users, branches] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: userIds }, instituteId: ctx.instituteId },
        select: {
          id: true,
          email: true,
          phone: true,
          staffProfile: { select: { fullName: true } },
          studentProfile: { select: { fullName: true } },
        },
      }),
      this.prisma.branch.findMany({
        where: { id: { in: branchIds }, instituteId: ctx.instituteId },
        select: { id: true, code: true, name: true },
      }),
    ]);
    const u = new Map(users.map((x) => [x.id, x]));
    const b = new Map(branches.map((x) => [x.id, x]));
    return rows.map((r) => {
        const actor = r.actorUserId ? u.get(r.actorUserId) : undefined;
        return {
          id: r.id.toString(),
          action: r.action,
          entityType: r.entityType,
          entityId: r.entityId,
          branch: r.branchId ? (b.get(r.branchId) ?? null) : null,
          actor: actor
            ? {
                id: actor.id,
                name: actor.staffProfile?.fullName ?? actor.studentProfile?.fullName ?? null,
                email: actor.email,
                phone: actor.phone,
              }
            : null,
          before: redact(r.beforeValue),
          after: redact(r.afterValue),
          requestId: r.requestId,
          createdAt: r.createdAt,
        };
      });
  }

  /**
   * Super Admin: kisi bhi branch ki activity file mein nikalna (180 din ya usse purani bhi).
   * Audit log kabhi delete nahi hota, isliye purana data bhi milta hai. Ek baar mein max EXPORT_MAX.
   */
  async export(ctx: AccessContext, q: Omit<AuditListQueryDto, 'page' | 'pageSize'>, rid?: string) {
    if (!hasRole(ctx, 'super_admin')) {
      throw ApiError.forbidden('Only the Super Admin can download activity');
    }
    const where = await this.whereFor(ctx, q);
    const total = await this.prisma.auditLog.count({ where });
    if (total > EXPORT_MAX) {
      throw ApiError.unprocessable(
        'TOO_MANY_ROWS',
        `${total} entries match. Choose a shorter date range or one branch (max ${EXPORT_MAX} per file).`,
      );
    }
    const rows: Awaited<ReturnType<PrismaService['auditLog']['findMany']>> = [];
    let cursor: bigint | undefined;
    for (;;) {
      const chunk = await this.prisma.auditLog.findMany({
        where: cursor ? { AND: [where, { id: { lt: cursor } }] } : where,
        orderBy: { id: 'desc' },
        take: 2000,
      });
      rows.push(...chunk);
      if (chunk.length < 2000) break;
      cursor = chunk[chunk.length - 1].id;
    }
    await this.audit.log({
      action: 'audit.exported',
      entityType: 'audit_log',
      instituteId: ctx.instituteId,
      branchId: q.branchId ?? null,
      actorUserId: ctx.userId,
      after: { ...q, rows: rows.length },
      requestId: rid,
    });
    return { data: await this.decorate(ctx, rows), meta: { total: rows.length } };
  }
}
