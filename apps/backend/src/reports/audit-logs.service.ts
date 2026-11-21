import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope } from '../access/scope';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { localDayRange } from '../fees/local-time';
import type { AuditListQueryDto } from './reports.dto';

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
  constructor(private readonly prisma: PrismaService) {}

  async list(ctx: AccessContext, q: AuditListQueryDto) {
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
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { id: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.auditLog.count({ where }),
    ]);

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
    return paged(
      rows.map((r) => {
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
      }),
      total,
      q,
    );
  }
}
