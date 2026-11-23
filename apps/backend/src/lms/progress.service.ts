import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { AccessContext } from '../access/access-context';
import { inScope } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { buildPdf } from '../fees/receipt-pdf';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { AssessmentsService } from './assessments.service';
import { ContentService } from './content.service';
import type { StudentProgressQueryDto } from './lms.dto';
import { LmsScope, type StudentBatch } from './lms-scope';

export interface CompletionRules {
  minLessonPercent?: number;
  requiredAssessmentIds?: string[];
  requiredAssignmentIds?: string[];
  minScorePercent?: number;
}

export interface Requirement {
  key: string;
  label: string;
  met: boolean;
  detail?: string;
}

/**
 * Pure completion rule check (unit-tested). A course is never complete just because it was opened:
 * there must be at least one lesson or one required item, and every configured rule must pass.
 */
export function evaluateRules(
  rules: CompletionRules,
  facts: {
    totalLessons: number;
    completedLessons: number;
    assessments: { id: string; title: string; passed: boolean; bestPercent: number | null }[];
    assignments: { id: string; title: string; reviewed: boolean }[];
  },
): {
  eligible: boolean;
  lessonPercent: number;
  averageScore: number | null;
  requirements: Requirement[];
} {
  const min = rules.minLessonPercent ?? 100;
  const lessonPercent = facts.totalLessons
    ? Math.floor((facts.completedLessons * 100) / facts.totalLessons)
    : 0;
  const req: Requirement[] = [];
  if (facts.totalLessons) {
    req.push({
      key: 'lessons',
      label: `Complete at least ${min}% of lessons`,
      met: lessonPercent >= min,
      detail: `${facts.completedLessons}/${facts.totalLessons}`,
    });
  }
  for (const a of facts.assessments)
    req.push({ key: `test:${a.id}`, label: `Pass ${a.title}`, met: a.passed });
  for (const a of facts.assignments)
    req.push({ key: `assignment:${a.id}`, label: `Get ${a.title} reviewed`, met: a.reviewed });
  const scores = facts.assessments.map((a) => a.bestPercent).filter((p): p is number => p !== null);
  const averageScore = scores.length
    ? Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 100) / 100
    : null;
  if (rules.minScorePercent !== undefined && facts.assessments.length) {
    req.push({
      key: 'score',
      label: `Average test score of at least ${rules.minScorePercent}%`,
      met: averageScore !== null && averageScore >= rules.minScorePercent,
      detail: averageScore === null ? undefined : `${averageScore}%`,
    });
  }
  return {
    eligible: req.length > 0 && req.every((r) => r.met),
    lessonPercent,
    averageScore,
    requirements: req,
  };
}

@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: LmsScope,
    private readonly content: ContentService,
    private readonly assessments: AssessmentsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Facts from real records for one student + course */
  private async facts(
    studentId: string,
    courseId: string,
    sb: StudentBatch[],
    rules: CompletionRules,
  ) {
    const lessonWhere = this.content.lessonWhereForStudent(sb, courseId);
    const [totalLessons, completedLessons] = await Promise.all([
      this.prisma.lesson.count({ where: lessonWhere }),
      this.prisma.lessonProgress.count({
        where: { studentId, completed: true, lesson: lessonWhere },
      }),
    ]);
    const reqA = rules.requiredAssessmentIds ?? [];
    const assessmentRows = reqA.length
      ? await this.prisma.assessment.findMany({
          where: { id: { in: reqA }, courseId, deletedAt: null },
          select: {
            id: true,
            title: true,
            passMarks: true,
            attempts: {
              where: { studentId, status: 'graded' },
              select: { passed: true, percentage: true },
            },
          },
        })
      : [];
    const assessments = reqA.map((id) => {
      const a = assessmentRows.find((x) => x.id === id);
      if (!a) return { id, title: 'Required test', passed: false, bestPercent: null };
      const best = a.attempts.reduce<number | null>(
        (m, t) =>
          t.percentage && (m === null || Number(t.percentage) > m) ? Number(t.percentage) : m,
        null,
      );
      const passed = a.attempts.some(
        (t) => t.passed === true || (a.passMarks === null && t.passed === null),
      );
      return { id, title: a.title, passed, bestPercent: best };
    });
    const reqS = rules.requiredAssignmentIds ?? [];
    const asg = reqS.length
      ? await this.prisma.assignment.findMany({
          where: { id: { in: reqS }, deletedAt: null },
          select: {
            id: true,
            title: true,
            submissions: { where: { studentId }, select: { status: true } },
          },
        })
      : [];
    const assignments = reqS.map((id) => {
      const a = asg.find((x) => x.id === id);
      return {
        id,
        title: a?.title ?? 'Required assignment',
        reviewed: a?.submissions[0]?.status === 'reviewed',
      };
    });
    return { totalLessons, completedLessons, assessments, assignments };
  }

  /** Evaluate and (if every rule passes) record completion. Idempotent. */
  async evaluate(ctx: AccessContext, courseId: string) {
    const batch = await this.scope.assertStudentCourse(ctx, courseId);
    const sb = await this.scope.studentBatches(ctx);
    const course = await this.scope.course(ctx, courseId);
    const rules = (course.completionRules ?? {}) as CompletionRules;
    const facts = await this.facts(ctx.userId, courseId, sb, rules);
    const r = evaluateRules(rules, facts);
    let completion = await this.prisma.courseCompletion.findUnique({
      where: { studentId_courseId: { studentId: ctx.userId, courseId } },
      select: {
        id: true,
        completedAt: true,
        certificate: { select: { id: true, certificateNo: true } },
      },
    });
    if (!completion && r.eligible) {
      try {
        completion = await this.prisma.$transaction(async (tx) => {
          const c = await tx.courseCompletion.create({
            data: {
              instituteId: ctx.instituteId,
              studentId: ctx.userId,
              courseId,
              batchId: batch.batchId,
              snapshot: { rules, ...r, facts } as unknown as Prisma.InputJsonValue,
            },
            select: {
              id: true,
              completedAt: true,
              certificate: { select: { id: true, certificateNo: true } },
            },
          });
          await this.audit.log(
            {
              action: 'lms.course.completed',
              entityType: 'course_completion',
              entityId: c.id,
              instituteId: ctx.instituteId,
              branchId: batch.branchId,
              actorUserId: ctx.userId,
              after: { courseId, lessonPercent: r.lessonPercent },
            },
            tx,
          );
          await this.notifications.notifyUsers(tx, {
            userIds: [ctx.userId],
            category: 'academics',
            type: 'learning',
            title: 'Course completed',
            body: `Congratulations! You have completed ${course.title}.`,
            data: { kind: 'course', courseId },
          });
          return c;
        });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        completion = await this.prisma.courseCompletion.findUnique({
          where: { studentId_courseId: { studentId: ctx.userId, courseId } },
          select: {
            id: true,
            completedAt: true,
            certificate: { select: { id: true, certificateNo: true } },
          },
        });
      }
    }
    return {
      courseId,
      courseTitle: course.title,
      ...r,
      totalLessons: facts.totalLessons,
      completedLessons: facts.completedLessons,
      completed: !!completion,
      completedAt: completion?.completedAt ?? null,
      certificate: completion?.certificate ?? null,
    };
  }

  /** Student learning dashboard - all numbers from backend records */
  async dashboard(ctx: AccessContext) {
    await this.assessments.finalizeExpired({ studentId: ctx.userId });
    const sb = await this.scope.studentBatches(ctx);
    const courses = await this.content.studentCourses(ctx);
    const now = new Date();
    const batchIds = sb.map((b) => b.batchId);
    const [upcomingTests, pendingAssignments, recentResults, recentFeedback] = await Promise.all([
      this.prisma.assessment.findMany({
        where: {
          instituteId: ctx.instituteId,
          deletedAt: null,
          kind: 'test',
          status: 'published',
          OR: this.scope.studentContentOr(sb),
          AND: [{ OR: [{ closesAt: null }, { closesAt: { gt: now } }] }],
          attempts: { none: { studentId: ctx.userId, status: { not: 'in_progress' } } },
        },
        orderBy: [{ opensAt: 'asc' }],
        take: 5,
        select: {
          id: true,
          title: true,
          opensAt: true,
          closesAt: true,
          durationMin: true,
          course: { select: { title: true } },
        },
      }),
      this.prisma.assignment.findMany({
        where: {
          deletedAt: null,
          status: 'published',
          batchId: { in: batchIds },
          OR: [
            { submissions: { none: { studentId: ctx.userId } } },
            { submissions: { some: { studentId: ctx.userId, status: 'returned' } } },
          ],
          AND: [{ OR: [{ dueAt: { gt: now } }, { allowLate: true }] }],
        },
        orderBy: { dueAt: 'asc' },
        take: 5,
        select: { id: true, title: true, dueAt: true, course: { select: { title: true } } },
      }),
      this.prisma.assessmentAttempt.findMany({
        where: {
          studentId: ctx.userId,
          status: 'graded',
          assessment: { OR: [{ showResultsAt: null }, { showResultsAt: { lte: now } }] },
        },
        orderBy: { submittedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          submittedAt: true,
          score: true,
          percentage: true,
          passed: true,
          assessment: { select: { title: true, kind: true, totalMarks: true } },
        },
      }),
      this.prisma.assignmentSubmission.findMany({
        where: {
          studentId: ctx.userId,
          status: { in: ['reviewed', 'returned'] },
          assignment: { deletedAt: null },
        },
        orderBy: { gradedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          status: true,
          marks: true,
          feedback: true,
          gradedAt: true,
          assignment: { select: { id: true, title: true, maxMarks: true } },
        },
      }),
    ]);
    const total = courses.reduce((s, c) => s + c.totalLessons, 0);
    const done = courses.reduce((s, c) => s + c.completedLessons, 0);
    return {
      overallPercent: total ? Math.floor((done * 100) / total) : 0,
      totalLessons: total,
      completedLessons: done,
      pendingLessons: total - done,
      courses,
      upcomingTests,
      pendingAssignments,
      recentResults: recentResults.map((r) => ({
        ...r,
        score: r.score?.toFixed(2) ?? null,
        percentage: r.percentage?.toFixed(2) ?? null,
        assessment: { ...r.assessment, totalMarks: r.assessment.totalMarks.toFixed(2) },
      })),
      recentFeedback: recentFeedback.map((f) => ({
        ...f,
        marks: f.status === 'reviewed' ? (f.marks?.toFixed(2) ?? null) : null,
        assignment: { ...f.assignment, maxMarks: f.assignment.maxMarks.toFixed(2) },
      })),
    };
  }

  // ======================= Staff: student progress =======================

  async studentsProgress(ctx: AccessContext, q: StudentProgressQueryDto) {
    const managed = await this.scope.managedBatches(ctx);
    const batchFilter: Prisma.StudentEnrollmentWhereInput =
      managed === 'all'
        ? {}
        : {
            batchId: {
              in: managed
                .filter((b) => b.courseIds === null || b.courseIds.includes(q.courseId))
                .map((b) => b.batchId),
            },
          };
    const where: Prisma.StudentEnrollmentWhereInput = {
      AND: [
        {
          instituteId: ctx.instituteId,
          status: 'active',
          batch: { deletedAt: null, courses: { some: { courseId: q.courseId } } },
        },
        batchFilter,
        q.batchId ? { batchId: q.batchId } : {},
        q.q ? { student: { fullName: { contains: q.q, mode: 'insensitive' } } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentEnrollment.findMany({
        where,
        orderBy: { student: { fullName: 'asc' } },
        select: {
          batchId: true,
          batch: { select: { code: true } },
          student: { select: { userId: true, fullName: true, studentCode: true } },
        },
        ...skipTake(q),
      }),
      this.prisma.studentEnrollment.count({ where }),
    ]);
    const ids = rows.map((r) => r.student.userId);
    const lessonBase = {
      courseId: q.courseId,
      deletedAt: null,
      status: 'published' as const,
      module: { deletedAt: null, status: 'published' as const },
    };
    const batchTotals = new Map<string, number>();
    for (const b of new Set(rows.map((r) => r.batchId))) {
      batchTotals.set(
        b,
        await this.prisma.lesson.count({
          where: { ...lessonBase, OR: [{ batchId: null }, { batchId: b }] },
        }),
      );
    }
    const [done, attempts, subs, completions] = await Promise.all([
      this.prisma.lessonProgress.groupBy({
        by: ['studentId'],
        where: { studentId: { in: ids }, completed: true, lesson: lessonBase },
        _count: { _all: true },
      }),
      this.prisma.assessmentAttempt.groupBy({
        by: ['studentId'],
        where: { studentId: { in: ids }, status: 'graded', assessment: { courseId: q.courseId } },
        _count: { _all: true },
        _avg: { percentage: true },
      }),
      this.prisma.assignmentSubmission.groupBy({
        by: ['studentId'],
        where: { studentId: { in: ids }, assignment: { courseId: q.courseId, deletedAt: null } },
        _count: { _all: true },
      }),
      this.prisma.courseCompletion.findMany({
        where: { studentId: { in: ids }, courseId: q.courseId },
        select: { studentId: true, completedAt: true },
      }),
    ]);
    return paged(
      rows.map((r) => {
        const sid = r.student.userId;
        const tl = batchTotals.get(r.batchId) ?? 0;
        const cl = done.find((d) => d.studentId === sid)?._count._all ?? 0;
        const at = attempts.find((a) => a.studentId === sid);
        return {
          student: r.student,
          batch: { id: r.batchId, code: r.batch.code },
          totalLessons: tl,
          completedLessons: cl,
          progressPercent: tl ? Math.floor((cl * 100) / tl) : 0,
          testsGraded: at?._count._all ?? 0,
          averageTestPercent: at?._avg.percentage?.toFixed(2) ?? null,
          submissions: subs.find((s) => s.studentId === sid)?._count._all ?? 0,
          completedAt: completions.find((c) => c.studentId === sid)?.completedAt ?? null,
        };
      }),
      total,
      q,
    );
  }

  // ======================= Certificates =======================

  private async issueTx(tx: Prisma.TransactionClient, completionId: string, issuerId: string) {
    const c = await tx.courseCompletion.findUniqueOrThrow({
      where: { id: completionId },
      select: {
        id: true,
        instituteId: true,
        studentId: true,
        courseId: true,
        batch: { select: { branchId: true, branch: { select: { code: true } } } },
        certificate: { select: { id: true } },
      },
    });
    if (c.certificate) return c.certificate.id;
    const year = new Date().getUTCFullYear();
    const counter = await tx.branchCounter.upsert({
      where: {
        branchId_counterType_year: { branchId: c.batch.branchId, counterType: 'certificate', year },
      },
      create: { branchId: c.batch.branchId, counterType: 'certificate', year, lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });
    const cert = await tx.certificate.create({
      data: {
        instituteId: c.instituteId,
        branchId: c.batch.branchId,
        studentId: c.studentId,
        courseId: c.courseId,
        completionId: c.id,
        certificateNo: `CERT-${c.batch.branch.code}-${year}-${String(counter.lastValue).padStart(5, '0')}`,
        verifyCode: randomBytes(10).toString('hex').toUpperCase(),
        issuedById: issuerId,
      },
      select: { id: true, certificateNo: true },
    });
    await this.audit.log(
      {
        action: 'lms.certificate.issued',
        entityType: 'certificate',
        entityId: cert.id,
        instituteId: c.instituteId,
        branchId: c.batch.branchId,
        actorUserId: issuerId,
        after: { certificateNo: cert.certificateNo, completionId },
      },
      tx,
    );
    return cert.id;
  }

  /** Student: certificate only after the backend has recorded completion */
  async studentCertificate(ctx: AccessContext, courseId: string) {
    const r = await this.evaluate(ctx, courseId);
    if (!r.completed)
      throw ApiError.conflict(
        'COURSE_NOT_COMPLETED',
        'Complete every course requirement to get the certificate',
      );
    const completion = await this.prisma.courseCompletion.findUniqueOrThrow({
      where: { studentId_courseId: { studentId: ctx.userId, courseId } },
      select: { id: true },
    });
    const id = await this.prisma.$transaction((tx) => this.issueTx(tx, completion.id, ctx.userId));
    return this.certificate(ctx, id);
  }

  async adminIssue(ctx: AccessContext, completionId: string) {
    const c = await this.prisma.courseCompletion.findFirst({
      where: { id: completionId, instituteId: ctx.instituteId },
      select: { batch: { select: { branchId: true } } },
    });
    if (!c || !inScope(ctx, c.batch.branchId))
      throw ApiError.notFound('Completion record not found');
    const id = await this.prisma.$transaction((tx) => this.issueTx(tx, completionId, ctx.userId));
    return this.certificate(ctx, id);
  }

  private async certRow(ctx: AccessContext, id: string) {
    const c = await this.prisma.certificate.findFirst({
      where: { id, instituteId: ctx.instituteId },
      select: {
        id: true,
        certificateNo: true,
        verifyCode: true,
        issuedAt: true,
        revokedAt: true,
        branchId: true,
        studentId: true,
        student: { select: { fullName: true, studentCode: true } },
        course: { select: { title: true, code: true } },
        branch: { select: { name: true, code: true } },
        institute: { select: { name: true } },
        completion: { select: { completedAt: true } },
      },
    });
    const staffOk = c && ctx.permissions.has('certificates.issue') && inScope(ctx, c.branchId);
    if (!c || (c.studentId !== ctx.userId && !staffOk))
      throw ApiError.notFound('Certificate not found');
    return c;
  }

  certificate(ctx: AccessContext, id: string) {
    return this.certRow(ctx, id).then(({ branchId: _b, ...c }) => c);
  }

  async myCertificates(ctx: AccessContext) {
    return this.prisma.certificate.findMany({
      where: { instituteId: ctx.instituteId, studentId: ctx.userId, revokedAt: null },
      orderBy: { issuedAt: 'desc' },
      select: {
        id: true,
        certificateNo: true,
        verifyCode: true,
        issuedAt: true,
        course: { select: { title: true, code: true } },
        completion: { select: { completedAt: true } },
      },
    });
  }

  async certificatePdf(ctx: AccessContext, id: string) {
    const c = await this.certRow(ctx, id);
    if (c.revokedAt) throw ApiError.conflict('CERTIFICATE_REVOKED', 'This certificate was revoked');
    const date = (d: Date) => d.toISOString().slice(0, 10);
    const pdf = buildPdf([
      { text: c.institute.name, size: 16, bold: true },
      { text: `${c.branch.name} (${c.branch.code})`, size: 9 },
      { text: '', rule: true, gapBefore: 6 },
      { text: 'CERTIFICATE OF COMPLETION', size: 15, bold: true, gapBefore: 18 },
      { text: 'This is to certify that', size: 10, gapBefore: 18 },
      { text: c.student.fullName, size: 16, bold: true, gapBefore: 8 },
      { text: `Student ID: ${c.student.studentCode}`, size: 9, gapBefore: 4 },
      { text: 'has successfully completed the course', size: 10, gapBefore: 14 },
      { text: c.course.title, size: 13, bold: true, gapBefore: 8 },
      { text: `Course code: ${c.course.code}`, size: 9, gapBefore: 4 },
      { text: 'Completion date', size: 10, right: date(c.completion.completedAt), gapBefore: 24 },
      { text: 'Issued on', size: 10, right: date(c.issuedAt) },
      { text: 'Certificate number', size: 10, right: c.certificateNo },
      { text: 'Verification code', size: 10, right: c.verifyCode },
      { text: '', rule: true, gapBefore: 10 },
      { text: `Verify: /api/v1/lms/certificates/verify/${c.verifyCode}`, size: 8, gapBefore: 6 },
    ]);
    return { pdf, fileName: `${c.certificateNo}.pdf` };
  }

  /** Public verification - minimal data only */
  async verify(code: string) {
    if (!/^[A-F0-9]{20}$/.test(code)) throw ApiError.notFound('Certificate not found');
    const c = await this.prisma.certificate.findUnique({
      where: { verifyCode: code },
      select: {
        certificateNo: true,
        issuedAt: true,
        revokedAt: true,
        student: { select: { fullName: true } },
        course: { select: { title: true } },
        institute: { select: { name: true } },
      },
    });
    if (!c) throw ApiError.notFound('Certificate not found');
    return {
      valid: !c.revokedAt,
      certificateNo: c.certificateNo,
      studentName: c.student.fullName,
      courseTitle: c.course.title,
      institute: c.institute.name,
      issuedAt: c.issuedAt,
    };
  }
}
