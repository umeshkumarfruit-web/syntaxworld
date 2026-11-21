import type { AccessContext } from '../access/access-context';
import { hasRole } from '../access/access-context';
import { branchIdsWhere } from '../access/scope';
import type { Prisma } from '../generated/prisma/client';

/** Aaj ki tareekh (UTC date) - DB ke DATE columns se compare ke liye */
export function today(): Date {
  return new Date(new Date().toISOString().slice(0, 10));
}

/** Trainer ka assignment abhi chal raha hai */
export function activeAssignmentWhere(trainerId: string): Prisma.TrainerAssignmentWhereInput {
  const t = today();
  return { trainerId, fromDate: { lte: t }, OR: [{ toDate: null }, { toDate: { gte: t } }] };
}

/**
 * Batch kaun dekh sakta hai (docs/07):
 *  SA / BA (batches.update): scope ki branches · Trainer: jahan abhi assigned · Student: jahan enrolled
 */
export function batchScopeWhere(ctx: AccessContext): Prisma.BatchWhereInput {
  const base: Prisma.BatchWhereInput = { instituteId: ctx.instituteId, deletedAt: null };
  // Branch staff (BA, receptionist: admission karte hain) -> apni branch ke saare batches
  if (ctx.permissions.has('batches.update') || ctx.permissions.has('enrollments.create')) {
    return { ...base, branchId: branchIdsWhere(ctx) };
  }
  const or: Prisma.BatchWhereInput[] = [];
  if (hasRole(ctx, 'trainer')) {
    or.push({ trainerAssignments: { some: activeAssignmentWhere(ctx.userId) } });
  }
  if (hasRole(ctx, 'student')) {
    or.push({ enrollments: { some: { studentId: ctx.userId, status: 'active' } } });
  }
  // Koi raasta nahi -> kuch nahi dikhega
  return { ...base, OR: or.length ? or : [{ id: { in: [] } }] };
}
