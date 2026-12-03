import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { hasRole } from '../access/access-context';
import { branchScopeDenied, inScope } from '../access/scope';
import { activeAssignmentWhere } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';

/** A batch the caller may manage, with the courses they may manage inside it */
export interface ManagedBatch {
  batchId: string;
  branchId: string;
  /** null = every course of the batch */
  courseIds: string[] | null;
}

export interface StudentBatch {
  batchId: string;
  branchId: string;
  courseIds: string[];
}

/**
 * Phase 8 LMS access rules (all checks server-side):
 *  - Super Admin (branchScope 'all' + courses.update): everything in the institute, incl. course-wide content.
 *  - Branch Admin (batches.update): batch-specific content of batches in their branches.
 *  - Trainer: batch-specific content of batches with an ACTIVE TrainerAssignment
 *    (limited to the assignment's course when it names one).
 *  - Student: published content of batches with an ACTIVE enrollment, plus course-wide content of
 *    courses linked to those batches.
 * Content with batchId = NULL (course-wide) can only be changed by the Super Admin.
 */
@Injectable()
export class LmsScope {
  constructor(private readonly prisma: PrismaService) {}

  isSuperAdmin(ctx: AccessContext) {
    return ctx.branchScope === 'all' && ctx.permissions.has('courses.update');
  }

  isBranchAdmin(ctx: AccessContext) {
    return ctx.permissions.has('batches.update');
  }

  /** Batches (and courses) the caller may manage. 'all' = Super Admin. */
  async managedBatches(ctx: AccessContext): Promise<'all' | ManagedBatch[]> {
    if (this.isSuperAdmin(ctx)) return 'all';
    const out = new Map<string, ManagedBatch>();
    if (this.isBranchAdmin(ctx) && ctx.branchScope !== 'all') {
      const rows = await this.prisma.batch.findMany({
        where: {
          instituteId: ctx.instituteId,
          deletedAt: null,
          branchId: { in: [...ctx.branchScope] },
        },
        select: { id: true, branchId: true },
      });
      for (const b of rows) out.set(b.id, { batchId: b.id, branchId: b.branchId, courseIds: null });
    }
    if (hasRole(ctx, 'trainer')) {
      const rows = await this.prisma.trainerAssignment.findMany({
        where: {
          ...activeAssignmentWhere(ctx.userId),
          batch: { instituteId: ctx.instituteId, deletedAt: null, status: { not: 'cancelled' } },
        },
        select: { batchId: true, courseId: true, batch: { select: { branchId: true } } },
      });
      for (const a of rows) {
        const cur = out.get(a.batchId);
        if (cur?.courseIds === null) continue; // already full access
        if (!a.courseId) {
          out.set(a.batchId, { batchId: a.batchId, branchId: a.batch.branchId, courseIds: null });
        } else {
          const ids = new Set(cur?.courseIds ?? []);
          ids.add(a.courseId);
          out.set(a.batchId, {
            batchId: a.batchId,
            branchId: a.batch.branchId,
            courseIds: [...ids],
          });
        }
      }
    }
    return [...out.values()];
  }

  /** Branches the caller may write branch-level data for (question bank ownership) */
  async managedBranchIds(ctx: AccessContext): Promise<'all' | string[]> {
    const m = await this.managedBatches(ctx);
    if (m === 'all') return 'all';
    return [...new Set(m.map((b) => b.branchId))];
  }

  /**
   * Course ids the caller may manage content for. 'all' = Super Admin.
   * (Trainer: courses of their batches; BA: courses of batches in their branches.)
   */
  async managedCourseIds(ctx: AccessContext): Promise<'all' | string[]> {
    const m = await this.managedBatches(ctx);
    if (m === 'all') return 'all';
    const ids = new Set<string>();
    const fullBatches = m.filter((b) => b.courseIds === null).map((b) => b.batchId);
    for (const b of m) for (const c of b.courseIds ?? []) ids.add(c);
    if (fullBatches.length) {
      const bc = await this.prisma.batchCourse.findMany({
        where: { batchId: { in: fullBatches } },
        select: { courseId: true },
      });
      for (const r of bc) ids.add(r.courseId);
    }
    return [...ids];
  }

  /** Course must exist in the institute (404 otherwise) */
  async course(ctx: AccessContext, courseId: string) {
    const c = await this.prisma.course.findFirst({
      where: { id: courseId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, title: true, code: true, status: true, completionRules: true },
    });
    if (!c) throw ApiError.notFound('Course not found');
    return c;
  }

  /**
   * Caller may write content for (courseId, batchId).
   * batchId null = course-wide (Super Admin only). Returns the batch's branchId (or null).
   */
  async assertCanManage(
    ctx: AccessContext,
    courseId: string,
    batchId: string | null | undefined,
  ): Promise<{ branchId: string | null }> {
    await this.course(ctx, courseId);
    if (!batchId) {
      if (!this.isSuperAdmin(ctx)) {
        throw ApiError.forbidden(
          'Only the Super Admin can manage course-wide content. Select a batch.',
        );
      }
      return { branchId: null };
    }
    const batch = await this.prisma.batch.findFirst({
      where: { id: batchId, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        id: true,
        branchId: true,
        courses: { where: { courseId }, select: { courseId: true } },
      },
    });
    if (!batch) throw ApiError.notFound('Batch not found');
    if (!batch.courses.length) {
      throw ApiError.unprocessable(
        'COURSE_NOT_IN_BATCH',
        'This course is not part of the selected batch',
      );
    }
    if (this.isSuperAdmin(ctx)) return { branchId: batch.branchId };
    const managed = await this.managedBatches(ctx);
    const mb = managed === 'all' ? null : managed.find((b) => b.batchId === batchId);
    if (managed !== 'all' && (!mb || (mb.courseIds !== null && !mb.courseIds.includes(courseId)))) {
      if (this.isBranchAdmin(ctx) && !inScope(ctx, batch.branchId)) throw branchScopeDenied();
      throw ApiError.forbidden('You are not assigned to this batch and course');
    }
    return { branchId: batch.branchId };
  }

  /** Staff read filter for content rows that have (courseId, batchId) */
  async staffContentWhere(
    ctx: AccessContext,
  ): Promise<{ courseId?: { in: string[] }; OR?: object[] } | object> {
    const m = await this.managedBatches(ctx);
    if (m === 'all') return {};
    const courseIds = await this.managedCourseIds(ctx);
    return {
      courseId: { in: courseIds as string[] },
      OR: [{ batchId: null }, { batchId: { in: m.map((b) => b.batchId) } }],
    };
  }

  /** Active enrollments of the logged-in student with each batch's courses */
  async studentBatches(ctx: AccessContext): Promise<StudentBatch[]> {
    if (!hasRole(ctx, 'student')) return [];
    const rows = await this.prisma.studentEnrollment.findMany({
      where: {
        instituteId: ctx.instituteId,
        studentId: ctx.userId,
        status: 'active',
        batch: { deletedAt: null },
      },
      select: {
        batchId: true,
        branchId: true,
        batch: { select: { courses: { select: { courseId: true } } } },
      },
    });
    return rows.map((r) => ({
      batchId: r.batchId,
      branchId: r.branchId,
      courseIds: r.batch.courses.map((c) => c.courseId),
    }));
  }

  /** Visibility filter for content with (courseId, batchId) for a student (no status filter) */
  studentContentOr(batches: StudentBatch[]) {
    const or: { courseId: string | { in: string[] }; batchId: string | null }[] = [];
    for (const b of batches) {
      for (const c of b.courseIds) or.push({ courseId: c, batchId: b.batchId });
      if (b.courseIds.length) or.push({ courseId: { in: b.courseIds }, batchId: null });
    }
    return or.length ? or : [{ courseId: { in: [] as string[] }, batchId: null }];
  }

  /** Student must be enrolled (active) in a batch that has the course. Returns that batch. */
  async assertStudentCourse(ctx: AccessContext, courseId: string): Promise<StudentBatch> {
    const batches = await this.studentBatches(ctx);
    const b = batches.find((x) => x.courseIds.includes(courseId));
    if (!b) throw ApiError.notFound('Course not found');
    return b;
  }

  /** Student can see a row with (courseId, batchId) */
  studentCanSee(batches: StudentBatch[], courseId: string, batchId: string | null): boolean {
    return batches.some(
      (b) => b.courseIds.includes(courseId) && (batchId === null || batchId === b.batchId),
    );
  }

  /** Active students who can see content (courseId, batchId) - for notifications */
  async audienceUserIds(
    ctx: AccessContext,
    courseId: string,
    batchId: string | null,
  ): Promise<string[]> {
    const where: Prisma.StudentEnrollmentWhereInput = {
      instituteId: ctx.instituteId,
      status: 'active',
      ...(batchId ? { batchId } : { batch: { deletedAt: null, courses: { some: { courseId } } } }),
    };
    const rows = await this.prisma.studentEnrollment.findMany({
      where,
      select: { studentId: true },
    });
    return [...new Set(rows.map((r) => r.studentId))];
  }

  /**
   * Notification ke liye: kisko (students) + kis branch ka maamla (batch ki branch;
   * course-wide content = NULL, kyunki course poore institute ka hai)
   */
  async audience(ctx: AccessContext, courseId: string, batchId: string | null) {
    const [userIds, branchId] = await Promise.all([
      this.audienceUserIds(ctx, courseId, batchId),
      this.branchOf(ctx, batchId),
    ]);
    return { branchId, to: { userIds } };
  }

  /** Batch ki branch (batch nahi = NULL) */
  async branchOf(ctx: AccessContext, batchId: string | null | undefined) {
    if (!batchId) return null;
    const b = await this.prisma.batch.findFirst({
      where: { id: batchId, instituteId: ctx.instituteId },
      select: { branchId: true },
    });
    return b?.branchId ?? null;
  }
}
