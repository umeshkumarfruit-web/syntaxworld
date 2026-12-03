import type { AccessContext } from '../access/access-context';
import type { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';

/**
 * Course kis branch ke liye: branchId NULL = sab branches ka (Super Admin),
 * set = sirf us branch ka. Ye batata hai caller ko kaun si branches ke courses dikhne chahiye.
 * null = koi filter nahi (Super Admin).
 */
export async function courseBranchIds(
  prisma: PrismaService,
  ctx: AccessContext,
): Promise<string[] | null> {
  if (ctx.branchScope === 'all') return null;
  const ids = new Set<string>(ctx.branchScope);
  if (ctx.roles.some((r) => r.key === 'student')) {
    // Student ka role branch-less hai: home branch + jahan padh raha hai
    const p = await prisma.studentProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId },
      select: {
        homeBranchId: true,
        enrollments: { where: { status: 'active' }, select: { branchId: true } },
      },
    });
    if (p) {
      ids.add(p.homeBranchId);
      for (const e of p.enrollments) ids.add(e.branchId);
    }
  }
  return [...ids];
}

/** Shared (sab branches) + in branches ke courses */
export const courseBranchWhere = (ids: string[] | null): Prisma.CourseWhereInput =>
  ids === null ? {} : { OR: [{ branchId: null }, { branchId: { in: ids } }] };
