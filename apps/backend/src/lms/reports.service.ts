import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { PrismaService } from '../database/prisma.service';
import type { ReportQueryDto } from './lms.dto';

/**
 * Read-only learning reports for Super Admin (all branches of the institute) and Branch Admin
 * (own branches). Aggregates only - no answers, submissions or other private student data.
 */
@Injectable()
export class LmsReportsService {
  constructor(private readonly prisma: PrismaService) {}

  private async branches(ctx: AccessContext, branchId?: string) {
    if (branchId) {
      const b = await this.prisma.branch.findUnique({
        where: { id: branchId },
        select: { id: true, instituteId: true },
      });
      assertBranchInScope(ctx, b);
    }
    return this.prisma.branch.findMany({
      where: {
        instituteId: ctx.instituteId,
        ...(branchId ? { id: branchId } : { id: branchIdsWhere(ctx) }),
      },
      select: { id: true, code: true, name: true },
      orderBy: { code: 'asc' },
    });
  }

  /** Branch-wise learning summary */
  async summary(ctx: AccessContext, q: ReportQueryDto) {
    const branches = await this.branches(ctx, q.branchId);
    const out = [];
    for (const b of branches) {
      const inBranch = { batch: { branchId: b.id, deletedAt: null } };
      const [
        students,
        lessons,
        tests,
        attempts,
        avg,
        assignments,
        submissions,
        reviewed,
        completions,
        certificates,
        active7d,
      ] = await Promise.all([
        this.prisma.studentEnrollment.count({ where: { branchId: b.id, status: 'active' } }),
        this.prisma.lesson.count({
          where: {
            instituteId: ctx.instituteId,
            deletedAt: null,
            status: 'published',
            ...inBranch,
          },
        }),
        this.prisma.assessment.count({
          where: {
            instituteId: ctx.instituteId,
            deletedAt: null,
            status: { in: ['published', 'closed'] },
            kind: 'test',
            ...inBranch,
          },
        }),
        this.prisma.assessmentAttempt.count({
          where: { status: { not: 'in_progress' }, assessment: inBranch },
        }),
        this.prisma.assessmentAttempt.aggregate({
          where: { status: 'graded', assessment: { kind: 'test', ...inBranch } },
          _avg: { percentage: true },
        }),
        this.prisma.assignment.count({
          where: { deletedAt: null, status: 'published', ...inBranch },
        }),
        this.prisma.assignmentSubmission.count({
          where: { assignment: { deletedAt: null, ...inBranch } },
        }),
        this.prisma.assignmentSubmission.count({
          where: { status: 'reviewed', assignment: { deletedAt: null, ...inBranch } },
        }),
        this.prisma.courseCompletion.count({
          where: { instituteId: ctx.instituteId, batch: { branchId: b.id } },
        }),
        this.prisma.certificate.count({
          where: { instituteId: ctx.instituteId, branchId: b.id, revokedAt: null },
        }),
        this.prisma.lessonProgress.groupBy({
          by: ['studentId'],
          where: {
            updatedAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
            student: { enrollments: { some: { branchId: b.id, status: 'active' } } },
          },
        }),
      ]);
      out.push({
        branch: b,
        activeStudents: students,
        learnersActiveLast7Days: active7d.length,
        batchLessonsPublished: lessons,
        testsPublished: tests,
        testAttempts: attempts,
        averageTestPercent: avg._avg.percentage?.toFixed(2) ?? null,
        assignmentsPublished: assignments,
        submissions,
        submissionsReviewed: reviewed,
        courseCompletions: completions,
        certificatesIssued: certificates,
      });
    }
    return out;
  }

  /** Course-wise performance (within the caller's branches) */
  async courses(ctx: AccessContext, q: ReportQueryDto) {
    const branchIds = (await this.branches(ctx, q.branchId)).map((b) => b.id);
    const courses = await this.prisma.course.findMany({
      where: {
        instituteId: ctx.instituteId,
        deletedAt: null,
        batchCourses: { some: { batch: { branchId: { in: branchIds }, deletedAt: null } } },
      },
      select: { id: true, code: true, title: true, status: true },
      orderBy: { title: 'asc' },
    });
    const out = [];
    for (const c of courses) {
      const batchWhere = {
        branchId: { in: branchIds },
        deletedAt: null,
        courses: { some: { courseId: c.id } },
      };
      const [enrolled, completions, avg, attempts, assignments, submissions] = await Promise.all([
        this.prisma.studentEnrollment.count({ where: { status: 'active', batch: batchWhere } }),
        this.prisma.courseCompletion.count({
          where: { courseId: c.id, batch: { branchId: { in: branchIds } } },
        }),
        this.prisma.assessmentAttempt.aggregate({
          where: {
            status: 'graded',
            assessment: { courseId: c.id, kind: 'test' },
            student: { enrollments: { some: { status: 'active', batch: batchWhere } } },
          },
          _avg: { percentage: true },
        }),
        this.prisma.assessmentAttempt.count({
          where: {
            status: { not: 'in_progress' },
            assessment: { courseId: c.id },
            student: { enrollments: { some: { status: 'active', batch: batchWhere } } },
          },
        }),
        this.prisma.assignment.count({
          where: {
            courseId: c.id,
            deletedAt: null,
            status: 'published',
            batch: { branchId: { in: branchIds } },
          },
        }),
        this.prisma.assignmentSubmission.count({
          where: {
            assignment: { courseId: c.id, deletedAt: null, batch: { branchId: { in: branchIds } } },
          },
        }),
      ]);
      out.push({
        course: c,
        enrolledStudents: enrolled,
        completions,
        completionRate: enrolled ? Math.round((completions * 10_000) / enrolled) / 100 : 0,
        testAttempts: attempts,
        averageTestPercent: avg._avg.percentage?.toFixed(2) ?? null,
        assignmentsPublished: assignments,
        submissions,
      });
    }
    return out;
  }
}
