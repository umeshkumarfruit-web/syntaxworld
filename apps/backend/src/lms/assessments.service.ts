import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake, type PageQueryDto } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  AssessmentListQueryDto,
  CreateAssessmentDto,
  GradeAttemptDto,
  SaveAnswerDto,
  SetAssessmentQuestionsDto,
  StudentAssessmentQueryDto,
  UpdateAssessmentDto,
} from './lms.dto';
import { LmsScope } from './lms-scope';
import {
  attemptDeadline,
  DEADLINE_GRACE_MS,
  displayState,
  isObjective,
  scoreAnswer,
  seededShuffle,
  totalScore,
  type QType,
} from './scoring';

type Tx = Prisma.TransactionClient;
/** Audit payload: plain JSON (Decimal -> string, Date -> ISO) */
const json = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);
const dec = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toFixed(2));

const ASSESSMENT_SELECT = {
  id: true,
  kind: true,
  courseId: true,
  batchId: true,
  moduleId: true,
  title: true,
  instructions: true,
  durationMin: true,
  totalMarks: true,
  passMarks: true,
  opensAt: true,
  closesAt: true,
  maxAttempts: true,
  shuffle: true,
  showResultsAt: true,
  showAnswers: true,
  immediateFeedback: true,
  status: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  course: { select: { title: true, code: true } },
  batch: { select: { code: true, name: true } },
} satisfies Prisma.AssessmentSelect;

type ARow = Prisma.AssessmentGetPayload<{ select: typeof ASSESSMENT_SELECT }>;
const view = (a: ARow, now = new Date()) => ({
  ...a,
  totalMarks: dec(a.totalMarks),
  passMarks: dec(a.passMarks),
  state: displayState(a, now),
});

@Injectable()
export class AssessmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: LmsScope,
    private readonly notifications: NotificationsService,
  ) {}

  private log(
    ctx: AccessContext,
    tx: Tx,
    action: string,
    entityType: string,
    entityId: string,
    extra: { before?: unknown; after?: unknown } = {},
    requestId?: string,
  ) {
    return this.audit.log(
      {
        action,
        entityType,
        entityId,
        instituteId: ctx.instituteId,
        actorUserId: ctx.userId,
        before: json(extra.before),
        after: json(extra.after),
        requestId,
      },
      tx,
    );
  }

  // ======================= Staff =======================

  async list(ctx: AccessContext, q: AssessmentListQueryDto) {
    const where: Prisma.AssessmentWhereInput = {
      AND: [
        { instituteId: ctx.instituteId, deletedAt: null },
        await this.scope.staffContentWhere(ctx),
        q.kind ? { kind: q.kind as 'test' } : { kind: { in: ['test', 'quiz'] } },
        q.courseId ? { courseId: q.courseId } : {},
        q.batchId ? { batchId: q.batchId } : {},
        q.status ? { status: q.status } : { status: { not: 'archived' } },
        q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assessment.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: { ...ASSESSMENT_SELECT, _count: { select: { questions: true, attempts: true } } },
        ...skipTake(q),
      }),
      this.prisma.assessment.count({ where }),
    ]);
    const now = new Date();
    return paged(
      rows.map(({ _count, ...a }) => ({
        ...view(a, now),
        questionCount: _count.questions,
        attemptCount: _count.attempts,
      })),
      total,
      q,
    );
  }

  private validateWindow(d: {
    opensAt?: Date | null;
    closesAt?: Date | null;
    durationMin?: number | null;
  }) {
    if (d.opensAt && d.closesAt && d.opensAt >= d.closesAt) {
      throw ApiError.unprocessable('INVALID_SCHEDULE', 'The end time must be after the start time');
    }
    if (
      d.opensAt &&
      d.closesAt &&
      d.durationMin &&
      d.closesAt.getTime() - d.opensAt.getTime() < d.durationMin * 60_000
    ) {
      throw ApiError.unprocessable(
        'INVALID_SCHEDULE',
        'The test window is shorter than the test duration',
      );
    }
  }

  async create(ctx: AccessContext, dto: CreateAssessmentDto, requestId?: string) {
    await this.scope.assertCanManage(ctx, dto.courseId, dto.batchId ?? null);
    if (dto.moduleId) {
      const ok = await this.prisma.courseModule.count({
        where: { id: dto.moduleId, courseId: dto.courseId, deletedAt: null },
      });
      if (!ok)
        throw ApiError.unprocessable('INVALID_MODULE', 'Module does not belong to this course');
    }
    const opensAt = dto.opensAt ? new Date(dto.opensAt) : null;
    const closesAt = dto.closesAt ? new Date(dto.closesAt) : null;
    this.validateWindow({ opensAt, closesAt, durationMin: dto.durationMin });
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assessment.create({
        data: {
          instituteId: ctx.instituteId,
          courseId: dto.courseId,
          batchId: dto.batchId,
          moduleId: dto.moduleId,
          kind: dto.kind,
          title: dto.title,
          instructions: dto.instructions,
          durationMin: dto.durationMin,
          totalMarks: 0,
          passMarks: dto.passMarks,
          opensAt,
          closesAt,
          maxAttempts: dto.maxAttempts ?? (dto.kind === 'quiz' ? 5 : 1),
          shuffle: dto.shuffle ?? false,
          showResultsAt: dto.showResultsAt ? new Date(dto.showResultsAt) : null,
          showAnswers: dto.showAnswers ?? dto.kind === 'quiz',
          immediateFeedback: dto.kind === 'quiz' ? (dto.immediateFeedback ?? false) : false,
          createdById: ctx.userId,
        },
        select: ASSESSMENT_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.assessment.created',
        'assessment',
        a.id,
        { after: { kind: a.kind, courseId: a.courseId, batchId: a.batchId, title: a.title } },
        requestId,
      );
      return view(a);
    });
  }

  private async forWrite(ctx: AccessContext, id: string) {
    const a = await this.prisma.assessment.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null, kind: { in: ['test', 'quiz'] } },
      select: ASSESSMENT_SELECT,
    });
    if (!a) throw ApiError.notFound('Test not found');
    await this.scope.assertCanManage(ctx, a.courseId, a.batchId);
    return a;
  }

  async get(ctx: AccessContext, id: string) {
    const a = await this.forWrite(ctx, id);
    const questions = await this.prisma.assessmentQuestion.findMany({
      where: { assessmentId: id },
      orderBy: { position: 'asc' },
      select: {
        position: true,
        marks: true,
        negativeMarks: true,
        question: {
          select: {
            id: true,
            qtype: true,
            body: true,
            explanation: true,
            answerKey: true,
            topic: true,
            difficulty: true,
            options: {
              orderBy: { position: 'asc' },
              select: { id: true, body: true, isCorrect: true },
            },
          },
        },
      },
    });
    return {
      ...view(a),
      questions: questions.map((q) => ({
        ...q,
        marks: dec(q.marks),
        negativeMarks: dec(q.negativeMarks),
      })),
    };
  }

  async update(ctx: AccessContext, id: string, dto: UpdateAssessmentDto, requestId?: string) {
    const cur = await this.forWrite(ctx, id);
    if (cur.status === 'archived')
      throw ApiError.conflict('ASSESSMENT_ARCHIVED', 'This test is archived');
    const liveOnly = ['title', 'instructions', 'closesAt', 'showResultsAt', 'showAnswers'];
    if (cur.status !== 'draft') {
      const blocked = Object.keys(dto).filter(
        (k) => (dto as Record<string, unknown>)[k] !== undefined && !liveOnly.includes(k),
      );
      if (blocked.length) {
        throw ApiError.conflict(
          'ASSESSMENT_LOCKED',
          `After publishing only these can change: title, instructions, end time, result release`,
        );
      }
    }
    const data: Prisma.AssessmentUpdateInput = {
      title: dto.title,
      instructions: dto.instructions,
      durationMin: dto.durationMin,
      passMarks: dto.passMarks,
      maxAttempts: dto.maxAttempts,
      shuffle: dto.shuffle,
      showAnswers: dto.showAnswers,
      immediateFeedback: cur.kind === 'quiz' ? dto.immediateFeedback : undefined,
      opensAt: dto.opensAt ? new Date(dto.opensAt) : undefined,
      closesAt: dto.closesAt ? new Date(dto.closesAt) : undefined,
      showResultsAt: dto.showResultsAt ? new Date(dto.showResultsAt) : undefined,
    };
    this.validateWindow({
      opensAt: (data.opensAt as Date | undefined) ?? cur.opensAt,
      closesAt: (data.closesAt as Date | undefined) ?? cur.closesAt,
      durationMin: dto.durationMin ?? cur.durationMin,
    });
    if (
      cur.status !== 'draft' &&
      dto.closesAt &&
      cur.closesAt &&
      new Date(dto.closesAt) < cur.closesAt
    ) {
      throw ApiError.conflict(
        'ASSESSMENT_LOCKED',
        'The end time of a published test can only be extended',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assessment.update({ where: { id }, data, select: ASSESSMENT_SELECT });
      await this.log(
        ctx,
        tx,
        'lms.assessment.updated',
        'assessment',
        id,
        { before: view(cur), after: view(a) },
        requestId,
      );
      return view(a);
    });
  }

  async setQuestions(
    ctx: AccessContext,
    id: string,
    dto: SetAssessmentQuestionsDto,
    requestId?: string,
  ) {
    const a = await this.forWrite(ctx, id);
    if (a.status !== 'draft')
      throw ApiError.conflict(
        'ASSESSMENT_LOCKED',
        'Questions can only be changed while the test is a draft',
      );
    const ids = dto.items.map((i) => i.questionId);
    if (new Set(ids).size !== ids.length)
      throw ApiError.unprocessable('DUPLICATE_QUESTION', 'A question can be added only once');
    const branches = await this.scope.managedBranchIds(ctx);
    const qs = await this.prisma.question.findMany({
      where: {
        id: { in: ids },
        instituteId: ctx.instituteId,
        courseId: a.courseId,
        status: 'active',
        ...(branches === 'all' ? {} : { OR: [{ branchId: null }, { branchId: { in: branches } }] }),
      },
      select: { id: true, marks: true, negativeMarks: true },
    });
    if (qs.length !== ids.length) {
      throw ApiError.unprocessable(
        'INVALID_QUESTIONS',
        'Every question must be an active question of this course that you can use',
      );
    }
    const byId = new Map(qs.map((q) => [q.id, q]));
    const rows = dto.items.map((it, i) => {
      const q = byId.get(it.questionId)!;
      return {
        assessmentId: id,
        questionId: it.questionId,
        position: i + 1,
        marks: new Prisma.Decimal(it.marks ?? q.marks),
        negativeMarks: new Prisma.Decimal(it.negativeMarks ?? q.negativeMarks),
      };
    });
    const total = rows.reduce((s, r) => s.plus(r.marks), new Prisma.Decimal(0));
    return this.prisma.$transaction(async (tx) => {
      await tx.assessmentQuestion.deleteMany({ where: { assessmentId: id } });
      await tx.assessmentQuestion.createMany({ data: rows });
      const updated = await tx.assessment.update({
        where: { id },
        data: { totalMarks: total },
        select: ASSESSMENT_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.assessment.questions_set',
        'assessment',
        id,
        { after: { questionIds: ids, totalMarks: total.toFixed(2) } },
        requestId,
      );
      return { ...view(updated), questionCount: rows.length };
    });
  }

  async publish(ctx: AccessContext, id: string, requestId?: string) {
    const a = await this.forWrite(ctx, id);
    if (a.status !== 'draft')
      throw ApiError.conflict('INVALID_STATE', 'Only a draft can be published');
    const count = await this.prisma.assessmentQuestion.count({ where: { assessmentId: id } });
    const bad = (m: string) => ApiError.unprocessable('INVALID_TEST_CONFIG', m);
    if (!count || a.totalMarks.lessThanOrEqualTo(0)) throw bad('Add at least one question');
    if (a.passMarks && a.passMarks.greaterThan(a.totalMarks))
      throw bad('Passing marks cannot be more than total marks');
    if (a.kind === 'test' && !a.durationMin) throw bad('Set a duration for the test');
    if (a.closesAt && a.closesAt <= new Date()) throw bad('The end time is already in the past');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.assessment.update({
        where: { id },
        data: { status: 'published', publishedAt: new Date() },
        select: ASSESSMENT_SELECT,
      });
      await this.log(ctx, tx, 'lms.assessment.published', 'assessment', id, {}, requestId);
      const upcoming = a.opensAt && a.opensAt > new Date();
      const when = a.opensAt
        ? ` It opens on ${a.opensAt.toISOString().slice(0, 16).replace('T', ' ')} UTC.`
        : '';
      await this.notifications.notifyUsers(tx, {
        userIds: await this.scope.audienceUserIds(ctx, a.courseId, a.batchId),
        category: 'academics',
        type: 'learning',
        title:
          a.kind === 'quiz'
            ? 'New quiz available'
            : upcoming
              ? 'Upcoming test'
              : 'New test published',
        body: `${a.title} (${a.course.title}).${when}`,
        data: { kind: a.kind, assessmentId: id, courseId: a.courseId },
      });
      return view(p);
    });
  }

  async setStatus(
    ctx: AccessContext,
    id: string,
    status: 'closed' | 'archived',
    requestId?: string,
  ) {
    const a = await this.forWrite(ctx, id);
    if (status === 'closed' && a.status !== 'published')
      throw ApiError.conflict('INVALID_STATE', 'Only a published test can be closed');
    await this.finalizeExpired({ assessmentId: id }, true);
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.assessment.update({
        where: { id },
        data: { status },
        select: ASSESSMENT_SELECT,
      });
      await this.log(
        ctx,
        tx,
        `lms.assessment.${status}`,
        'assessment',
        id,
        { before: { status: a.status } },
        requestId,
      );
      return view(p);
    });
  }

  async attempts(ctx: AccessContext, id: string, q: PageQueryDto) {
    await this.forWrite(ctx, id);
    await this.finalizeExpired({ assessmentId: id });
    const where: Prisma.AssessmentAttemptWhereInput = {
      assessmentId: id,
      ...(q.q ? { student: { fullName: { contains: q.q, mode: 'insensitive' } } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assessmentAttempt.findMany({
        where,
        orderBy: [{ submittedAt: 'desc' }, { startedAt: 'desc' }],
        select: {
          id: true,
          attemptNo: true,
          startedAt: true,
          submittedAt: true,
          deadlineAt: true,
          score: true,
          percentage: true,
          passed: true,
          status: true,
          autoSubmitted: true,
          gradedAt: true,
          student: { select: { userId: true, fullName: true, studentCode: true } },
        },
        ...skipTake(q),
      }),
      this.prisma.assessmentAttempt.count({ where }),
    ]);
    return paged(
      rows.map((r) => ({
        ...r,
        score: dec(r.score),
        percentage: dec(r.percentage),
        needsReview: r.status === 'submitted',
      })),
      total,
      q,
    );
  }

  private async attemptForStaff(ctx: AccessContext, attemptId: string) {
    const at = await this.prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, assessment: { instituteId: ctx.instituteId, deletedAt: null } },
      select: { id: true, assessmentId: true, status: true, studentId: true },
    });
    if (!at) throw ApiError.notFound('Attempt not found');
    await this.forWrite(ctx, at.assessmentId);
    return at;
  }

  async attemptForReview(ctx: AccessContext, attemptId: string) {
    await this.attemptForStaff(ctx, attemptId);
    await this.finalizeExpired({ attemptId });
    return this.attemptDetail(attemptId, { includeKey: true });
  }

  async grade(ctx: AccessContext, attemptId: string, dto: GradeAttemptDto, requestId?: string) {
    const at = await this.attemptForStaff(ctx, attemptId);
    if (at.status === 'in_progress')
      throw ApiError.conflict('ATTEMPT_IN_PROGRESS', 'The student has not submitted yet');
    const links = await this.prisma.assessmentQuestion.findMany({
      where: { assessmentId: at.assessmentId },
      select: { questionId: true, marks: true, question: { select: { qtype: true } } },
    });
    const byQ = new Map(links.map((l) => [l.questionId, l]));
    for (const g of dto.answers) {
      const l = byQ.get(g.questionId);
      if (!l) throw ApiError.unprocessable('INVALID_QUESTION', 'Question is not part of this test');
      if (isObjective(l.question.qtype as QType)) {
        throw ApiError.unprocessable('AUTO_GRADED', 'Objective questions are graded automatically');
      }
      if (new Prisma.Decimal(g.marksAwarded).greaterThan(l.marks)) {
        throw ApiError.unprocessable('MARKS_TOO_HIGH', `Marks cannot exceed ${l.marks.toFixed(2)}`);
      }
    }
    const result = await this.prisma.$transaction(async (tx) => {
      const before = await tx.attemptAnswer.findMany({
        where: { attemptId, questionId: { in: dto.answers.map((a) => a.questionId) } },
      });
      const now = new Date();
      for (const g of dto.answers) {
        await tx.attemptAnswer.upsert({
          where: { attemptId_questionId: { attemptId, questionId: g.questionId } },
          create: {
            attemptId,
            questionId: g.questionId,
            selectedOptionIds: [],
            marksAwarded: g.marksAwarded,
            feedback: g.feedback,
            gradedById: ctx.userId,
            gradedAt: now,
          },
          update: {
            marksAwarded: g.marksAwarded,
            feedback: g.feedback,
            gradedById: ctx.userId,
            gradedAt: now,
          },
        });
      }
      const r = await this.recomputeTotals(tx, attemptId, ctx.userId);
      await this.log(
        ctx,
        tx,
        'lms.attempt.graded',
        'assessment_attempt',
        attemptId,
        {
          before: before.map((b) => ({ questionId: b.questionId, marks: dec(b.marksAwarded) })),
          after: { answers: dto.answers, ...r },
        },
        requestId,
      );
      if (r.status === 'graded') {
        const a = await tx.assessment.findUniqueOrThrow({
          where: { id: at.assessmentId },
          select: { title: true, showResultsAt: true },
        });
        if (!a.showResultsAt || a.showResultsAt <= now) {
          await this.notifications.notifyUsers(tx, {
            userIds: [at.studentId],
            category: 'academics',
            type: 'result',
            title: 'Test result available',
            body: `Your result for ${a.title} is ready.`,
            data: { kind: 'attempt', attemptId },
          });
        }
      }
      return r;
    });
    return result;
  }

  // ======================= Evaluation core =======================

  /** Recalculate score/percentage/pass from stored answers. Status 'graded' once nothing is pending. */
  private async recomputeTotals(tx: Tx, attemptId: string, graderId: string | null) {
    const at = await tx.assessmentAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: {
        assessment: {
          select: {
            totalMarks: true,
            passMarks: true,
            questions: { select: { questionId: true, question: { select: { qtype: true } } } },
          },
        },
      },
    });
    const answers = await tx.attemptAnswer.findMany({
      where: { attemptId },
      select: { questionId: true, marksAwarded: true, answerText: true },
    });
    const byQ = new Map(answers.map((a) => [a.questionId, a]));
    const awarded = at.assessment.questions.map((l) => {
      const a = byQ.get(l.questionId);
      if (!a) return new Prisma.Decimal(0); // unanswered
      if (a.marksAwarded !== null) return a.marksAwarded;
      // subjective without marks: blank answers are 0, others wait for review
      return a.answerText?.trim() ? null : new Prisma.Decimal(0);
    });
    const t = totalScore({
      awarded,
      totalMarks: at.assessment.totalMarks,
      passMarks: at.assessment.passMarks,
    });
    const status = t.complete ? 'graded' : 'submitted';
    await tx.assessmentAttempt.update({
      where: { id: attemptId },
      data: {
        score: t.score,
        percentage: t.complete ? t.percentage : null,
        passed: t.passed,
        status,
        ...(t.complete && graderId ? { gradedById: graderId, gradedAt: new Date() } : {}),
      },
    });
    return {
      status,
      score: t.score.toFixed(2),
      percentage: t.complete ? t.percentage.toFixed(2) : null,
      passed: t.passed,
    };
  }

  /**
   * Submit + evaluate exactly once. The status flip (in_progress -> submitted) is the lock:
   * a second submit / auto-submit finds 0 rows and does nothing.
   */
  private async finalize(attemptId: string, auto: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.assessmentAttempt.updateMany({
        where: { id: attemptId, status: 'in_progress' },
        data: { status: 'submitted', submittedAt: new Date(), autoSubmitted: auto },
      });
      if (!claimed.count) return false;
      const links = await tx.assessmentQuestion.findMany({
        where: { assessment: { attempts: { some: { id: attemptId } } } },
        select: {
          questionId: true,
          marks: true,
          negativeMarks: true,
          question: {
            select: { qtype: true, options: { where: { isCorrect: true }, select: { id: true } } },
          },
        },
      });
      const answers = await tx.attemptAnswer.findMany({ where: { attemptId } });
      const byQ = new Map(answers.map((a) => [a.questionId, a]));
      for (const l of links) {
        const a = byQ.get(l.questionId);
        if (!a || !isObjective(l.question.qtype as QType)) continue;
        const s = scoreAnswer({
          qtype: l.question.qtype as QType,
          marks: l.marks,
          negativeMarks: l.negativeMarks,
          correctOptionIds: l.question.options.map((o) => o.id),
          selectedOptionIds: a.selectedOptionIds,
        });
        await tx.attemptAnswer.update({
          where: { attemptId_questionId: { attemptId, questionId: l.questionId } },
          data: { marksAwarded: s.marksAwarded, isCorrect: s.isCorrect },
        });
      }
      await this.recomputeTotals(tx, attemptId, null);
      return true;
    });
  }

  /** Auto-submit attempts whose server deadline (+grace) has passed. */
  async finalizeExpired(
    f: { assessmentId?: string; attemptId?: string; studentId?: string },
    all = false,
  ) {
    const cutoff = new Date(Date.now() - DEADLINE_GRACE_MS);
    const rows = await this.prisma.assessmentAttempt.findMany({
      where: {
        status: 'in_progress',
        ...(all ? {} : { deadlineAt: { lt: cutoff } }),
        ...(f.assessmentId ? { assessmentId: f.assessmentId } : {}),
        ...(f.attemptId ? { id: f.attemptId } : {}),
        ...(f.studentId ? { studentId: f.studentId } : {}),
      },
      select: { id: true },
      take: 500,
    });
    for (const r of rows) await this.finalize(r.id, true);
  }

  // ======================= Student =======================

  private studentWhere(
    sb: Awaited<ReturnType<LmsScope['studentBatches']>>,
  ): Prisma.AssessmentWhereInput {
    return {
      deletedAt: null,
      kind: { in: ['test', 'quiz'] },
      status: { in: ['published', 'closed'] },
      OR: this.scope.studentContentOr(sb),
    };
  }

  async studentList(ctx: AccessContext, q: StudentAssessmentQueryDto) {
    await this.finalizeExpired({ studentId: ctx.userId });
    const sb = await this.scope.studentBatches(ctx);
    const now = new Date();
    const bucket: Prisma.AssessmentWhereInput =
      q.bucket === 'upcoming'
        ? { status: 'published', opensAt: { gt: now } }
        : q.bucket === 'active'
          ? {
              status: 'published',
              OR: [{ opensAt: null }, { opensAt: { lte: now } }],
              AND: [{ OR: [{ closesAt: null }, { closesAt: { gt: now } }] }],
            }
          : q.bucket === 'completed'
            ? { OR: [{ status: 'closed' }, { closesAt: { lte: now } }] }
            : {};
    const where: Prisma.AssessmentWhereInput = {
      AND: [
        { instituteId: ctx.instituteId },
        this.studentWhere(sb),
        bucket,
        q.kind ? { kind: q.kind as 'test' } : {},
        q.courseId ? { courseId: q.courseId } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assessment.findMany({
        where,
        orderBy: [{ opensAt: 'asc' }, { createdAt: 'desc' }],
        select: {
          ...ASSESSMENT_SELECT,
          _count: { select: { questions: true } },
          attempts: {
            where: { studentId: ctx.userId },
            select: { status: true, percentage: true, passed: true },
          },
        },
        ...skipTake(q),
      }),
      this.prisma.assessment.count({ where }),
    ]);
    return paged(
      rows.map(({ _count, attempts, ...a }) => {
        const used = attempts.filter((x) => x.status !== 'in_progress').length;
        return {
          ...this.studentSafe(view(a, now)),
          questionCount: _count.questions,
          attemptsUsed: used,
          attemptsLeft: Math.max(0, a.maxAttempts - used),
          inProgress: attempts.some((x) => x.status === 'in_progress'),
        };
      }),
      total,
      q,
    );
  }

  /** Strip fields a student does not need */
  private studentSafe<T extends ReturnType<typeof view>>(a: T) {
    const { publishedAt: _p, createdAt: _c, updatedAt: _u, ...rest } = a;
    return rest;
  }

  private async studentAssessment(ctx: AccessContext, id: string) {
    const sb = await this.scope.studentBatches(ctx);
    const a = await this.prisma.assessment.findFirst({
      where: { id, instituteId: ctx.instituteId, ...this.studentWhere(sb) },
      select: ASSESSMENT_SELECT,
    });
    if (!a) throw ApiError.notFound('Test not found');
    return a;
  }

  async studentDetail(ctx: AccessContext, id: string) {
    await this.finalizeExpired({ studentId: ctx.userId, assessmentId: id });
    const a = await this.studentAssessment(ctx, id);
    const now = new Date();
    const [questionCount, attempts] = await Promise.all([
      this.prisma.assessmentQuestion.count({ where: { assessmentId: id } }),
      this.prisma.assessmentAttempt.findMany({
        where: { assessmentId: id, studentId: ctx.userId },
        orderBy: { attemptNo: 'asc' },
        select: {
          id: true,
          attemptNo: true,
          status: true,
          startedAt: true,
          submittedAt: true,
          deadlineAt: true,
          score: true,
          percentage: true,
          passed: true,
        },
      }),
    ]);
    const used = attempts.filter((x) => x.status !== 'in_progress').length;
    const inProgress = attempts.find((x) => x.status === 'in_progress');
    const state = displayState(a, now);
    let blockedReason: string | null = null;
    if (!inProgress) {
      if (state === 'scheduled') blockedReason = 'This test has not started yet';
      else if (state === 'completed') blockedReason = 'This test has ended';
      else if (used >= a.maxAttempts) blockedReason = 'You have used all attempts';
    }
    const released = !a.showResultsAt || a.showResultsAt <= now;
    return {
      ...this.studentSafe(view(a, now)),
      questionCount,
      attemptsUsed: used,
      attemptsLeft: Math.max(0, a.maxAttempts - used),
      inProgressAttemptId: inProgress?.id ?? null,
      canStart: !!inProgress || !blockedReason,
      blockedReason,
      resultsReleased: released,
      attempts: attempts.map((t) => ({
        ...t,
        score: released ? dec(t.score) : null,
        percentage: released ? dec(t.percentage) : null,
        passed: released ? t.passed : null,
      })),
      serverNow: now.toISOString(),
    };
  }

  async start(ctx: AccessContext, id: string, requestId?: string) {
    await this.finalizeExpired({ studentId: ctx.userId, assessmentId: id });
    const a = await this.studentAssessment(ctx, id);
    const existing = await this.prisma.assessmentAttempt.findFirst({
      where: { assessmentId: id, studentId: ctx.userId, status: 'in_progress' },
      select: { id: true },
    });
    if (existing) return this.studentAttempt(ctx, existing.id); // resume (network drop / app restart)
    const now = new Date();
    const state = displayState(a, now);
    if (state === 'scheduled')
      throw ApiError.conflict('TEST_NOT_OPEN', 'This test has not started yet');
    if (state !== 'active') throw ApiError.conflict('TEST_CLOSED', 'This test has ended');
    try {
      const attemptId = await this.prisma.$transaction(async (tx) => {
        const used = await tx.assessmentAttempt.count({
          where: { assessmentId: id, studentId: ctx.userId },
        });
        if (used >= a.maxAttempts)
          throw ApiError.conflict('NO_ATTEMPTS_LEFT', 'You have used all attempts');
        const at = await tx.assessmentAttempt.create({
          data: {
            assessmentId: id,
            studentId: ctx.userId,
            attemptNo: used + 1,
            startedAt: now,
            deadlineAt: attemptDeadline(now, a.durationMin, a.closesAt),
          },
          select: { id: true },
        });
        await this.log(
          ctx,
          tx,
          'lms.attempt.started',
          'assessment_attempt',
          at.id,
          { after: { assessmentId: id, attemptNo: used + 1 } },
          requestId,
        );
        return at.id;
      });
      return this.studentAttempt(ctx, attemptId);
    } catch (e) {
      // Two taps at once: unique (assessment, student, attempt_no) / one-in-progress index -> resume
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.prisma.assessmentAttempt.findFirst({
          where: { assessmentId: id, studentId: ctx.userId, status: 'in_progress' },
          select: { id: true },
        });
        if (again) return this.studentAttempt(ctx, again.id);
        throw ApiError.conflict('NO_ATTEMPTS_LEFT', 'You have used all attempts');
      }
      throw e;
    }
  }

  private async ownAttempt(ctx: AccessContext, attemptId: string) {
    const at = await this.prisma.assessmentAttempt.findFirst({
      where: { id: attemptId, studentId: ctx.userId, assessment: { instituteId: ctx.instituteId } },
      select: {
        id: true,
        status: true,
        deadlineAt: true,
        assessmentId: true,
        assessment: {
          select: {
            kind: true,
            immediateFeedback: true,
            shuffle: true,
            showResultsAt: true,
            showAnswers: true,
            title: true,
          },
        },
      },
    });
    if (!at) throw ApiError.notFound('Attempt not found');
    return at;
  }

  /** Attempt screen data: NEVER includes isCorrect / answerKey / explanation */
  async studentAttempt(ctx: AccessContext, attemptId: string) {
    await this.finalizeExpired({ attemptId });
    const at = await this.ownAttempt(ctx, attemptId);
    if (at.status !== 'in_progress') {
      return { attemptId, status: at.status, finished: true as const };
    }
    const [links, answers] = await Promise.all([
      this.prisma.assessmentQuestion.findMany({
        where: { assessmentId: at.assessmentId },
        orderBy: { position: 'asc' },
        select: {
          marks: true,
          question: {
            select: {
              id: true,
              qtype: true,
              body: true,
              options: { orderBy: { position: 'asc' }, select: { id: true, body: true } },
            },
          },
        },
      }),
      this.prisma.attemptAnswer.findMany({
        where: { attemptId },
        select: { questionId: true, selectedOptionIds: true, answerText: true, isCorrect: true },
      }),
    ]);
    const ordered = at.assessment.shuffle ? seededShuffle(links, attemptId) : links;
    const saved = new Map(answers.map((a) => [a.questionId, a]));
    const now = new Date();
    return {
      attemptId,
      status: at.status,
      finished: false as const,
      title: at.assessment.title,
      kind: at.assessment.kind,
      immediateFeedback: at.assessment.immediateFeedback,
      deadlineAt: at.deadlineAt,
      serverNow: now.toISOString(),
      remainingSec: at.deadlineAt
        ? Math.max(0, Math.floor((at.deadlineAt.getTime() - now.getTime()) / 1000))
        : null,
      questions: ordered.map((l, i) => {
        const s = saved.get(l.question.id);
        return {
          number: i + 1,
          id: l.question.id,
          qtype: l.question.qtype,
          body: l.question.body,
          marks: dec(l.marks),
          options: at.assessment.shuffle
            ? seededShuffle(l.question.options, attemptId + l.question.id)
            : l.question.options,
          answer: s ? { selectedOptionIds: s.selectedOptionIds, answerText: s.answerText } : null,
          locked: at.assessment.immediateFeedback && !!s,
        };
      }),
    };
  }

  async saveAnswer(ctx: AccessContext, attemptId: string, dto: SaveAnswerDto) {
    const at = await this.ownAttempt(ctx, attemptId);
    if (at.status !== 'in_progress')
      throw ApiError.conflict('ATTEMPT_SUBMITTED', 'This attempt is already submitted');
    if (at.deadlineAt && at.deadlineAt.getTime() + DEADLINE_GRACE_MS < Date.now()) {
      await this.finalize(attemptId, true);
      throw ApiError.conflict(
        'ATTEMPT_EXPIRED',
        'Time is up. Your answers were submitted automatically.',
      );
    }
    const link = await this.prisma.assessmentQuestion.findUnique({
      where: {
        assessmentId_questionId: { assessmentId: at.assessmentId, questionId: dto.questionId },
      },
      select: {
        marks: true,
        negativeMarks: true,
        question: {
          select: {
            qtype: true,
            explanation: true,
            options: { select: { id: true, isCorrect: true } },
          },
        },
      },
    });
    if (!link)
      throw ApiError.unprocessable('INVALID_QUESTION', 'Question is not part of this test');
    const qtype = link.question.qtype as QType;
    const selected = [...new Set(dto.selectedOptionIds ?? [])];
    if (isObjective(qtype)) {
      const valid = new Set(link.question.options.map((o) => o.id));
      if (selected.some((s) => !valid.has(s)))
        throw ApiError.unprocessable('INVALID_OPTION', 'Invalid option');
      if (qtype !== 'mcq_multi' && selected.length > 1)
        throw ApiError.unprocessable('INVALID_OPTION', 'Select only one option');
    } else if (selected.length) {
      throw ApiError.unprocessable('INVALID_OPTION', 'Type your answer for this question');
    }
    const feedback = at.assessment.immediateFeedback;
    if (feedback) {
      const exists = await this.prisma.attemptAnswer.count({
        where: { attemptId, questionId: dto.questionId },
      });
      if (exists) throw ApiError.conflict('ANSWER_LOCKED', 'This answer is already checked');
    }
    const data = {
      selectedOptionIds: isObjective(qtype) ? selected : [],
      answerText: isObjective(qtype) ? null : (dto.answerText ?? null),
      answeredAt: new Date(),
    };
    await this.prisma.attemptAnswer.upsert({
      where: { attemptId_questionId: { attemptId, questionId: dto.questionId } },
      create: { attemptId, questionId: dto.questionId, ...data },
      update: data,
    });
    if (feedback && isObjective(qtype)) {
      const correct = link.question.options.filter((o) => o.isCorrect).map((o) => o.id);
      const s = scoreAnswer({
        qtype,
        marks: link.marks,
        negativeMarks: link.negativeMarks,
        correctOptionIds: correct,
        selectedOptionIds: selected,
      });
      return {
        saved: true,
        feedback: {
          isCorrect: s.isCorrect,
          correctOptionIds: correct,
          explanation: link.question.explanation,
        },
      };
    }
    return { saved: true, feedback: null };
  }

  async submit(ctx: AccessContext, attemptId: string, requestId?: string) {
    const at = await this.ownAttempt(ctx, attemptId);
    if (at.status === 'in_progress') {
      const late = !!at.deadlineAt && at.deadlineAt.getTime() + DEADLINE_GRACE_MS < Date.now();
      const done = await this.finalize(attemptId, late);
      if (done) {
        await this.audit.log({
          action: 'lms.attempt.submitted',
          entityType: 'assessment_attempt',
          entityId: attemptId,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          after: { auto: late },
          requestId,
        });
      }
    }
    return this.studentResult(ctx, attemptId);
  }

  async studentResult(ctx: AccessContext, attemptId: string) {
    await this.finalizeExpired({ attemptId });
    const at = await this.ownAttempt(ctx, attemptId);
    if (at.status === 'in_progress')
      throw ApiError.conflict('ATTEMPT_IN_PROGRESS', 'Submit the test to see the result');
    const now = new Date();
    const released = !at.assessment.showResultsAt || at.assessment.showResultsAt <= now;
    if (!released) {
      return {
        attemptId,
        released: false,
        releaseAt: at.assessment.showResultsAt,
        status: at.status,
      };
    }
    const showKey = at.assessment.showAnswers || at.assessment.immediateFeedback;
    return { released: true, ...(await this.attemptDetail(attemptId, { includeKey: showKey })) };
  }

  /** Shared detail; includeKey=false hides correct options, model answers and explanations */
  private async attemptDetail(attemptId: string, o: { includeKey: boolean }) {
    const at = await this.prisma.assessmentAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      select: {
        id: true,
        attemptNo: true,
        status: true,
        startedAt: true,
        submittedAt: true,
        autoSubmitted: true,
        score: true,
        percentage: true,
        passed: true,
        gradedAt: true,
        student: { select: { userId: true, fullName: true, studentCode: true } },
        assessment: {
          select: { id: true, title: true, kind: true, totalMarks: true, passMarks: true },
        },
        answers: true,
      },
    });
    const links = await this.prisma.assessmentQuestion.findMany({
      where: { assessmentId: at.assessment.id },
      orderBy: { position: 'asc' },
      select: {
        marks: true,
        question: {
          select: {
            id: true,
            qtype: true,
            body: true,
            explanation: true,
            answerKey: true,
            options: {
              orderBy: { position: 'asc' },
              select: { id: true, body: true, isCorrect: true },
            },
          },
        },
      },
    });
    const byQ = new Map(at.answers.map((a) => [a.questionId, a]));
    const { answers: _a, ...head } = at;
    return {
      ...head,
      score: dec(at.score),
      percentage: dec(at.percentage),
      pendingReview: at.status === 'submitted',
      assessment: {
        ...at.assessment,
        totalMarks: dec(at.assessment.totalMarks),
        passMarks: dec(at.assessment.passMarks),
      },
      questions: links.map((l, i) => {
        const a = byQ.get(l.question.id);
        const q = l.question;
        return {
          number: i + 1,
          id: q.id,
          qtype: q.qtype,
          body: q.body,
          marks: dec(l.marks),
          options: q.options.map((op) => (o.includeKey ? op : { id: op.id, body: op.body })),
          selectedOptionIds: a?.selectedOptionIds ?? [],
          answerText: a?.answerText ?? null,
          marksAwarded: dec(a?.marksAwarded),
          isCorrect: a?.isCorrect ?? null,
          feedback: a?.feedback ?? null,
          ...(o.includeKey ? { explanation: q.explanation, answerKey: q.answerKey } : {}),
        };
      }),
    };
  }
}
