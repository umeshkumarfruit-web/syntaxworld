import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import type {
  CreateQuestionDto,
  OptionDto,
  QuestionListQueryDto,
  UpdateQuestionDto,
} from './lms.dto';
import { LmsScope } from './lms-scope';
import { isObjective, type QType } from './scoring';

export const QUESTION_SELECT = {
  id: true,
  courseId: true,
  moduleId: true,
  branchId: true,
  qtype: true,
  body: true,
  answerKey: true,
  explanation: true,
  topic: true,
  difficulty: true,
  marks: true,
  negativeMarks: true,
  status: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  options: {
    orderBy: { position: 'asc' },
    select: { id: true, body: true, isCorrect: true, position: true },
  },
} satisfies Prisma.QuestionSelect;

type QRow = Prisma.QuestionGetPayload<{ select: typeof QUESTION_SELECT }>;
export const questionView = (q: QRow) => ({
  ...q,
  marks: q.marks.toFixed(2),
  negativeMarks: q.negativeMarks.toFixed(2),
});

/** Option rules per question type (backend-enforced) */
export function validateOptions(qtype: QType, options: OptionDto[] | undefined) {
  const bad = (m: string) => ApiError.unprocessable('INVALID_OPTIONS', m);
  if (!isObjective(qtype)) {
    if (options?.length) throw bad('Short and long answer questions have no options');
    return [];
  }
  const opts = options ?? [];
  const correct = opts.filter((o) => o.isCorrect).length;
  if (qtype === 'true_false') {
    if (opts.length !== 2 || correct !== 1)
      throw bad('True/false needs exactly 2 options with 1 correct');
  } else {
    if (opts.length < 2) throw bad('Multiple choice needs at least 2 options');
    if (qtype === 'mcq_single' && correct !== 1)
      throw bad('Single choice needs exactly 1 correct option');
    if (qtype === 'mcq_multi' && correct < 1) throw bad('Mark at least 1 correct option');
  }
  if (new Set(opts.map((o) => o.body.toLowerCase())).size !== opts.length)
    throw bad('Options must be different');
  return opts;
}

/**
 * Question bank. Ownership: branchId NULL = course-wide (Super Admin). Otherwise a branch's trainers /
 * branch admin. Read: anyone who manages the course sees course-wide + own-branch questions.
 * Questions used in a non-draft test are locked (results stay auditable).
 */
@Injectable()
export class QuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: LmsScope,
  ) {}

  private async readWhere(ctx: AccessContext): Promise<Prisma.QuestionWhereInput> {
    const branches = await this.scope.managedBranchIds(ctx);
    if (branches === 'all') return { instituteId: ctx.instituteId };
    const courseIds = (await this.scope.managedCourseIds(ctx)) as string[];
    return {
      instituteId: ctx.instituteId,
      courseId: { in: courseIds },
      OR: [{ branchId: null }, { branchId: { in: branches } }],
    };
  }

  async list(ctx: AccessContext, q: QuestionListQueryDto) {
    const where: Prisma.QuestionWhereInput = {
      AND: [
        await this.readWhere(ctx),
        { status: q.status ?? 'active' },
        q.courseId ? { courseId: q.courseId } : {},
        q.moduleId ? { moduleId: q.moduleId } : {},
        q.topic ? { topic: { equals: q.topic, mode: 'insensitive' } } : {},
        q.qtype ? { qtype: q.qtype as QType } : {},
        q.difficulty ? { difficulty: q.difficulty as 'easy' } : {},
        q.q ? { body: { contains: q.q, mode: 'insensitive' } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.question.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: QUESTION_SELECT,
        ...skipTake(q),
      }),
      this.prisma.question.count({ where }),
    ]);
    return paged(rows.map(questionView), total, q);
  }

  async topics(ctx: AccessContext, courseId: string) {
    const rows = await this.prisma.question.findMany({
      where: {
        AND: [await this.readWhere(ctx), { courseId, status: 'active', topic: { not: null } }],
      },
      distinct: ['topic'],
      select: { topic: true },
      orderBy: { topic: 'asc' },
    });
    return rows.map((r) => r.topic);
  }

  async get(ctx: AccessContext, id: string) {
    const q = await this.prisma.question.findFirst({
      where: { AND: [await this.readWhere(ctx), { id }] },
      select: QUESTION_SELECT,
    });
    if (!q) throw ApiError.notFound('Question not found');
    return questionView(q);
  }

  private async resolveBranch(
    ctx: AccessContext,
    courseId: string,
    branchId?: string,
  ): Promise<string | null> {
    const branches = await this.scope.managedBranchIds(ctx);
    const courseIds = await this.scope.managedCourseIds(ctx);
    await this.scope.course(ctx, courseId);
    if (courseIds !== 'all' && !courseIds.includes(courseId))
      throw ApiError.forbidden('You are not assigned to this course');
    if (branches === 'all') return branchId ?? null;
    if (branchId) {
      if (!branches.includes(branchId))
        throw ApiError.forbidden('You cannot add questions for this branch');
      return branchId;
    }
    if (branches.length === 1) return branches[0];
    throw ApiError.unprocessable('BRANCH_REQUIRED', 'Select the branch this question belongs to');
  }

  private async assertWritable(ctx: AccessContext, id: string) {
    const q = await this.prisma.question.findFirst({
      where: { AND: [await this.readWhere(ctx), { id }] },
      select: QUESTION_SELECT,
    });
    if (!q) throw ApiError.notFound('Question not found');
    const branches = await this.scope.managedBranchIds(ctx);
    if (branches !== 'all' && (q.branchId === null || !branches.includes(q.branchId))) {
      throw ApiError.forbidden('Only the owner branch can change this question');
    }
    return q;
  }

  async create(ctx: AccessContext, dto: CreateQuestionDto, requestId?: string) {
    const branchId = await this.resolveBranch(ctx, dto.courseId, dto.branchId);
    if (dto.moduleId) {
      const ok = await this.prisma.courseModule.count({
        where: { id: dto.moduleId, courseId: dto.courseId, deletedAt: null },
      });
      if (!ok)
        throw ApiError.unprocessable('INVALID_MODULE', 'Module does not belong to this course');
    }
    const opts = validateOptions(dto.qtype, dto.options);
    return this.prisma.$transaction(async (tx) => {
      const q = await tx.question.create({
        data: {
          instituteId: ctx.instituteId,
          courseId: dto.courseId,
          moduleId: dto.moduleId,
          branchId,
          qtype: dto.qtype,
          body: dto.body,
          answerKey: dto.answerKey,
          explanation: dto.explanation,
          topic: dto.topic,
          difficulty: dto.difficulty ?? 'medium',
          marks: dto.marks,
          negativeMarks: dto.negativeMarks ?? 0,
          createdById: ctx.userId,
          options: {
            create: opts.map((o, i) => ({ body: o.body, isCorrect: o.isCorrect, position: i + 1 })),
          },
        },
        select: QUESTION_SELECT,
      });
      await this.audit.log(
        {
          action: 'lms.question.created',
          entityType: 'question',
          entityId: q.id,
          instituteId: ctx.instituteId,
          branchId,
          actorUserId: ctx.userId,
          after: { courseId: q.courseId, qtype: q.qtype },
          requestId,
        },
        tx,
      );
      return questionView(q);
    });
  }

  async update(ctx: AccessContext, id: string, dto: UpdateQuestionDto, requestId?: string) {
    const cur = await this.assertWritable(ctx, id);
    const used = await this.prisma.assessmentQuestion.count({
      where: { questionId: id, assessment: { status: { not: 'draft' } } },
    });
    if (used)
      throw ApiError.conflict(
        'QUESTION_IN_USE',
        'This question is used in a published test. Create a new question instead.',
      );
    const opts = dto.options ? validateOptions(cur.qtype, dto.options) : null;
    const { options: _o, ...data } = dto;
    return this.prisma.$transaction(async (tx) => {
      if (opts) {
        await tx.questionOption.deleteMany({ where: { questionId: id } });
        await tx.questionOption.createMany({
          data: opts.map((o, i) => ({
            questionId: id,
            body: o.body,
            isCorrect: o.isCorrect,
            position: i + 1,
          })),
        });
      }
      const q = await tx.question.update({ where: { id }, data, select: QUESTION_SELECT });
      await this.audit.log(
        {
          action: 'lms.question.updated',
          entityType: 'question',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: questionView(cur),
          after: questionView(q),
          requestId,
        },
        tx,
      );
      return questionView(q);
    });
  }

  async setArchived(ctx: AccessContext, id: string, archived: boolean, requestId?: string) {
    await this.assertWritable(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const q = await tx.question.update({
        where: { id },
        data: { status: archived ? 'archived' : 'active' },
        select: QUESTION_SELECT,
      });
      await this.audit.log(
        {
          action: archived ? 'lms.question.archived' : 'lms.question.restored',
          entityType: 'question',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          requestId,
        },
        tx,
      );
      return questionView(q);
    });
  }
}
