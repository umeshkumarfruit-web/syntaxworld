import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake, type PageQueryDto } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { FilesService } from '../storage/files.service';
import type {
  AssignmentListQueryDto,
  CreateAssignmentDto,
  GradeSubmissionDto,
  ReturnSubmissionDto,
  StudentAssignmentQueryDto,
  SubmitAssignmentDto,
  UpdateAssignmentDto,
} from './lms.dto';
import { LmsScope } from './lms-scope';

type Tx = Prisma.TransactionClient;
/** Audit payload: plain JSON (Decimal -> string, Date -> ISO) */
const json = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);
const dec = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toFixed(2));

const FILE_REF = {
  select: { file: { select: { id: true, originalName: true, mimeType: true, sizeBytes: true } } },
} as const;
const fileList = (
  rows: { file: { id: string; originalName: string; mimeType: string; sizeBytes: bigint } }[],
) => rows.map((r) => ({ ...r.file, sizeBytes: Number(r.file.sizeBytes) }));

const ASSIGNMENT_SELECT = {
  id: true,
  batchId: true,
  courseId: true,
  moduleId: true,
  title: true,
  instructions: true,
  dueAt: true,
  maxMarks: true,
  status: true,
  allowResubmit: true,
  allowLate: true,
  publishedAt: true,
  createdAt: true,
  updatedAt: true,
  course: { select: { title: true, code: true } },
  batch: { select: { code: true, name: true, branchId: true } },
  module: { select: { title: true } },
  attachments: FILE_REF,
} satisfies Prisma.AssignmentSelect;

type ARow = Prisma.AssignmentGetPayload<{ select: typeof ASSIGNMENT_SELECT }>;
const view = ({ attachments, ...a }: ARow) => ({
  ...a,
  maxMarks: dec(a.maxMarks),
  attachments: fileList(attachments),
});

const SUBMISSION_SELECT = {
  id: true,
  assignmentId: true,
  studentId: true,
  answerText: true,
  submittedAt: true,
  isLate: true,
  version: true,
  status: true,
  marks: true,
  feedback: true,
  gradedAt: true,
  updatedAt: true,
  files: FILE_REF,
  student: { select: { fullName: true, studentCode: true } },
} satisfies Prisma.AssignmentSubmissionSelect;
type SRow = Prisma.AssignmentSubmissionGetPayload<{ select: typeof SUBMISSION_SELECT }>;
const subView = ({ files, ...s }: SRow) => ({ ...s, marks: dec(s.marks), files: fileList(files) });

/** Student-facing status of an assignment */
export function studentStatus(
  a: { dueAt: Date },
  s: { status: string } | null,
  now = new Date(),
): 'not_started' | 'submitted' | 'under_review' | 'reviewed' | 'returned' | 'overdue' {
  if (!s) return a.dueAt < now ? 'overdue' : 'not_started';
  return s.status as 'submitted';
}

@Injectable()
export class AssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly scope: LmsScope,
    private readonly files: FilesService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Notification log ke liye assignment ke batch ki branch */
  private async assignmentBranch(ctx: AccessContext, tx: Tx, assignmentId: string) {
    const a = await tx.assignment.findFirst({
      where: { id: assignmentId, batch: { instituteId: ctx.instituteId } },
      select: { batch: { select: { branchId: true } } },
    });
    return a?.batch.branchId ?? null;
  }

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

  private async managedBatchWhere(ctx: AccessContext): Promise<Prisma.AssignmentWhereInput> {
    const m = await this.scope.managedBatches(ctx);
    if (m === 'all') return { batch: { instituteId: ctx.instituteId } };
    return {
      batch: { instituteId: ctx.instituteId },
      OR: m.map((b) =>
        b.courseIds
          ? { batchId: b.batchId, courseId: { in: b.courseIds } }
          : { batchId: b.batchId },
      ),
    };
  }

  // ======================= Staff =======================

  async list(ctx: AccessContext, q: AssignmentListQueryDto) {
    const where: Prisma.AssignmentWhereInput = {
      AND: [
        { deletedAt: null },
        await this.managedBatchWhere(ctx),
        q.batchId ? { batchId: q.batchId } : {},
        q.courseId ? { courseId: q.courseId } : {},
        q.status ? { status: q.status } : {},
        q.q ? { title: { contains: q.q, mode: 'insensitive' } } : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assignment.findMany({
        where,
        orderBy: { dueAt: 'desc' },
        select: { ...ASSIGNMENT_SELECT, submissions: { select: { status: true } } },
        ...skipTake(q),
      }),
      this.prisma.assignment.count({ where }),
    ]);
    return paged(
      rows.map(({ submissions, ...a }) => ({
        ...view(a),
        submittedCount: submissions.length,
        toReviewCount: submissions.filter(
          (s) => s.status === 'submitted' || s.status === 'under_review',
        ).length,
        reviewedCount: submissions.filter((s) => s.status === 'reviewed').length,
      })),
      total,
      q,
    );
  }

  private async checkAttachments(ctx: AccessContext, ids: string[] | undefined) {
    for (const id of ids ?? []) await this.files.assertOwnUpload(ctx, id);
  }

  async create(ctx: AccessContext, dto: CreateAssignmentDto, requestId?: string) {
    await this.scope.assertCanManage(ctx, dto.courseId, dto.batchId);
    if (dto.moduleId) {
      const ok = await this.prisma.courseModule.count({
        where: { id: dto.moduleId, courseId: dto.courseId, deletedAt: null },
      });
      if (!ok)
        throw ApiError.unprocessable('INVALID_MODULE', 'Module does not belong to this course');
    }
    await this.checkAttachments(ctx, dto.attachmentFileIds);
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assignment.create({
        data: {
          batchId: dto.batchId,
          courseId: dto.courseId,
          moduleId: dto.moduleId,
          title: dto.title,
          instructions: dto.instructions,
          dueAt: new Date(dto.dueAt),
          maxMarks: dto.maxMarks,
          allowResubmit: dto.allowResubmit ?? false,
          allowLate: dto.allowLate ?? false,
          createdById: ctx.userId,
          attachments: {
            create: [...new Set(dto.attachmentFileIds ?? [])].map((fileId) => ({ fileId })),
          },
        },
        select: ASSIGNMENT_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.assignment.created',
        'assignment',
        a.id,
        { after: { batchId: a.batchId, courseId: a.courseId, title: a.title } },
        requestId,
      );
      return view(a);
    });
  }

  private async forWrite(ctx: AccessContext, id: string) {
    const a = await this.prisma.assignment.findFirst({
      where: { id, deletedAt: null, batch: { instituteId: ctx.instituteId } },
      select: ASSIGNMENT_SELECT,
    });
    if (!a) throw ApiError.notFound('Assignment not found');
    if (!a.courseId) {
      // legacy (pre-Phase 8) assignment without a course: batch manager only
      const m = await this.scope.managedBatches(ctx);
      if (m !== 'all' && !m.some((b) => b.batchId === a.batchId))
        throw ApiError.notFound('Assignment not found');
    } else {
      await this.scope.assertCanManage(ctx, a.courseId, a.batchId);
    }
    return a;
  }

  get(ctx: AccessContext, id: string) {
    return this.forWrite(ctx, id).then(view);
  }

  async update(ctx: AccessContext, id: string, dto: UpdateAssignmentDto, requestId?: string) {
    const cur = await this.forWrite(ctx, id);
    if (dto.moduleId && cur.courseId) {
      const ok = await this.prisma.courseModule.count({
        where: { id: dto.moduleId, courseId: cur.courseId, deletedAt: null },
      });
      if (!ok)
        throw ApiError.unprocessable('INVALID_MODULE', 'Module does not belong to this course');
    }
    if (dto.maxMarks !== undefined && cur.status === 'published') {
      const graded = await this.prisma.assignmentSubmission.count({
        where: { assignmentId: id, marks: { not: null } },
      });
      if (graded)
        throw ApiError.conflict(
          'ASSIGNMENT_GRADED',
          'Total marks cannot change after grading started',
        );
    }
    await this.checkAttachments(ctx, dto.attachmentFileIds);
    const { attachmentFileIds, ...rest } = dto;
    return this.prisma.$transaction(async (tx) => {
      if (attachmentFileIds) {
        await tx.assignmentAttachment.deleteMany({ where: { assignmentId: id } });
        await tx.assignmentAttachment.createMany({
          data: [...new Set(attachmentFileIds)].map((fileId) => ({ assignmentId: id, fileId })),
        });
      }
      const a = await tx.assignment.update({
        where: { id },
        data: { ...rest, dueAt: rest.dueAt ? new Date(rest.dueAt) : undefined },
        select: ASSIGNMENT_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.assignment.updated',
        'assignment',
        id,
        { before: view(cur), after: view(a) },
        requestId,
      );
      return view(a);
    });
  }

  async publish(ctx: AccessContext, id: string, requestId?: string) {
    const a = await this.forWrite(ctx, id);
    if (a.status === 'published') throw ApiError.conflict('INVALID_STATE', 'Already published');
    if (a.dueAt <= new Date())
      throw ApiError.unprocessable('INVALID_DUE_DATE', 'The due date is already in the past');
    return this.prisma.$transaction(async (tx) => {
      const p = await tx.assignment.update({
        where: { id },
        data: { status: 'published', publishedAt: new Date() },
        select: ASSIGNMENT_SELECT,
      });
      await this.log(ctx, tx, 'lms.assignment.published', 'assignment', id, {}, requestId);
      const students = await tx.studentEnrollment.findMany({
        where: { batchId: a.batchId, status: 'active' },
        select: { studentId: true },
      });
      await this.notifications.send(tx, {
        template: 'assignment.new',
        vars: { title: a.title, due: a.dueAt.toISOString().slice(0, 10) },
        instituteId: ctx.instituteId,
        branchId: await this.scope.branchOf(ctx, a.batchId),
        to: { userIds: students.map((s) => s.studentId) },
        data: { kind: 'assignment', assignmentId: id },
      });
      return view(p);
    });
  }

  async remove(ctx: AccessContext, id: string, requestId?: string) {
    await this.forWrite(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.assignment.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.log(ctx, tx, 'lms.assignment.deleted', 'assignment', id, {}, requestId);
    });
  }

  /** Roster of the batch with each student's submission (paged over active enrollments) */
  async submissions(ctx: AccessContext, id: string, q: PageQueryDto) {
    const a = await this.forWrite(ctx, id);
    const where: Prisma.StudentEnrollmentWhereInput = {
      batchId: a.batchId,
      status: 'active',
      ...(q.q ? { student: { fullName: { contains: q.q, mode: 'insensitive' } } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentEnrollment.findMany({
        where,
        orderBy: { student: { fullName: 'asc' } },
        select: { student: { select: { userId: true, fullName: true, studentCode: true } } },
        ...skipTake(q),
      }),
      this.prisma.studentEnrollment.count({ where }),
    ]);
    const subs = await this.prisma.assignmentSubmission.findMany({
      where: { assignmentId: id, studentId: { in: rows.map((r) => r.student.userId) } },
      select: {
        id: true,
        studentId: true,
        status: true,
        submittedAt: true,
        isLate: true,
        marks: true,
        version: true,
      },
    });
    const now = new Date();
    return paged(
      rows.map((r) => {
        const s = subs.find((x) => x.studentId === r.student.userId) ?? null;
        return {
          student: r.student,
          status: studentStatus(a, s, now),
          submission: s ? { ...s, marks: dec(s.marks) } : null,
        };
      }),
      total,
      q,
    );
  }

  private async submissionForStaff(ctx: AccessContext, id: string) {
    const s = await this.prisma.assignmentSubmission.findFirst({
      where: { id, assignment: { deletedAt: null, batch: { instituteId: ctx.instituteId } } },
      select: {
        ...SUBMISSION_SELECT,
        assignment: { select: { id: true, title: true, maxMarks: true } },
      },
    });
    if (!s) throw ApiError.notFound('Submission not found');
    await this.forWrite(ctx, s.assignmentId);
    return s;
  }

  async submission(ctx: AccessContext, id: string) {
    const { assignment, ...s } = await this.submissionForStaff(ctx, id);
    return { ...subView(s), assignment: { ...assignment, maxMarks: dec(assignment.maxMarks) } };
  }

  async markUnderReview(ctx: AccessContext, id: string, requestId?: string) {
    const s = await this.submissionForStaff(ctx, id);
    if (s.status !== 'submitted')
      throw ApiError.conflict('INVALID_STATE', 'Only a new submission can be moved to review');
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.assignmentSubmission.update({
        where: { id },
        data: { status: 'under_review' },
        select: SUBMISSION_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.submission.under_review',
        'assignment_submission',
        id,
        {},
        requestId,
      );
      return subView(u);
    });
  }

  async grade(ctx: AccessContext, id: string, dto: GradeSubmissionDto, requestId?: string) {
    const s = await this.submissionForStaff(ctx, id);
    if (s.status === 'returned')
      throw ApiError.conflict('INVALID_STATE', 'Wait for the student to resubmit');
    if (new Prisma.Decimal(dto.marks).greaterThan(s.assignment.maxMarks)) {
      throw ApiError.unprocessable(
        'MARKS_TOO_HIGH',
        `Marks cannot exceed ${s.assignment.maxMarks.toFixed(2)}`,
      );
    }
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.assignmentSubmission.update({
        where: { id },
        data: {
          status: 'reviewed',
          marks: dto.marks,
          feedback: dto.feedback,
          gradedById: ctx.userId,
          gradedAt: new Date(),
        },
        select: SUBMISSION_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.submission.graded',
        'assignment_submission',
        id,
        {
          before: { marks: dec(s.marks), status: s.status },
          after: { marks: dto.marks, feedback: dto.feedback },
        },
        requestId,
      );
      await this.notifications.send(tx, {
        template: 'assignment.graded',
        vars: {
          title: s.assignment.title,
          marks: new Prisma.Decimal(dto.marks).toFixed(2),
          max: s.assignment.maxMarks.toFixed(2),
        },
        instituteId: ctx.instituteId,
        branchId: await this.assignmentBranch(ctx, tx, s.assignmentId),
        to: { userIds: [s.studentId] },
        data: { kind: 'submission', assignmentId: s.assignmentId },
      });
      return subView(u);
    });
  }

  async returnForCorrection(
    ctx: AccessContext,
    id: string,
    dto: ReturnSubmissionDto,
    requestId?: string,
  ) {
    const s = await this.submissionForStaff(ctx, id);
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.assignmentSubmission.update({
        where: { id },
        data: {
          status: 'returned',
          feedback: dto.feedback,
          marks: null,
          gradedById: ctx.userId,
          gradedAt: new Date(),
        },
        select: SUBMISSION_SELECT,
      });
      await this.log(
        ctx,
        tx,
        'lms.submission.returned',
        'assignment_submission',
        id,
        { before: { status: s.status, marks: dec(s.marks) }, after: { feedback: dto.feedback } },
        requestId,
      );
      await this.notifications.send(tx, {
        template: 'assignment.returned',
        vars: { title: s.assignment.title },
        instituteId: ctx.instituteId,
        branchId: await this.assignmentBranch(ctx, tx, s.assignmentId),
        to: { userIds: [s.studentId] },
        data: { kind: 'submission', assignmentId: s.assignmentId },
      });
      return subView(u);
    });
  }

  /** Signed link for an attachment / submission file the caller may see */
  async fileUrl(
    ctx: AccessContext,
    kind: 'attachment' | 'submission',
    parentId: string,
    fileId: string,
  ) {
    if (kind === 'attachment') {
      const att = await this.prisma.assignmentAttachment.findUnique({
        where: { assignmentId_fileId: { assignmentId: parentId, fileId } },
        select: {
          assignment: {
            select: {
              batchId: true,
              status: true,
              deletedAt: true,
              batch: { select: { instituteId: true } },
            },
          },
        },
      });
      if (!att || att.assignment.deletedAt || att.assignment.batch.instituteId !== ctx.instituteId)
        throw ApiError.notFound('File not found');
      const sb = await this.scope.studentBatches(ctx);
      const isStudent =
        att.assignment.status === 'published' &&
        sb.some((b) => b.batchId === att.assignment.batchId);
      if (!isStudent) {
        if (!ctx.permissions.has('assignments.create')) throw ApiError.notFound('File not found');
        await this.forWrite(ctx, parentId);
      }
    } else {
      const sf = await this.prisma.assignmentSubmissionFile.findUnique({
        where: { submissionId_fileId: { submissionId: parentId, fileId } },
        select: { submission: { select: { studentId: true } } },
      });
      if (!sf) throw ApiError.notFound('File not found');
      if (sf.submission.studentId !== ctx.userId) {
        if (!ctx.permissions.has('assignments.grade')) throw ApiError.notFound('File not found');
        await this.submissionForStaff(ctx, parentId);
      }
    }
    return this.files.signMediaUrl(ctx, fileId);
  }

  // ======================= Student =======================

  private async studentAssignment(ctx: AccessContext, id: string) {
    const sb = await this.scope.studentBatches(ctx);
    const a = await this.prisma.assignment.findFirst({
      where: {
        id,
        deletedAt: null,
        status: 'published',
        batchId: { in: sb.map((b) => b.batchId) },
        batch: { instituteId: ctx.instituteId },
      },
      select: ASSIGNMENT_SELECT,
    });
    if (!a) throw ApiError.notFound('Assignment not found');
    return a;
  }

  async studentList(ctx: AccessContext, q: StudentAssignmentQueryDto) {
    const sb = await this.scope.studentBatches(ctx);
    const mine = { studentId: ctx.userId };
    const filter: Prisma.AssignmentWhereInput =
      q.filter === 'pending'
        ? {
            OR: [
              { submissions: { none: mine } },
              { submissions: { some: { ...mine, status: 'returned' } } },
            ],
          }
        : q.filter === 'submitted'
          ? { submissions: { some: { ...mine, status: { in: ['submitted', 'under_review'] } } } }
          : q.filter === 'reviewed'
            ? { submissions: { some: { ...mine, status: 'reviewed' } } }
            : {};
    const where: Prisma.AssignmentWhereInput = {
      AND: [
        {
          deletedAt: null,
          status: 'published',
          batchId: { in: sb.map((b) => b.batchId) },
          batch: { instituteId: ctx.instituteId },
        },
        q.courseId ? { courseId: q.courseId } : {},
        filter,
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.assignment.findMany({
        where,
        orderBy: { dueAt: q.filter === 'pending' ? 'asc' : 'desc' },
        select: {
          ...ASSIGNMENT_SELECT,
          submissions: {
            where: mine,
            select: { status: true, marks: true, submittedAt: true, isLate: true },
          },
        },
        ...skipTake(q),
      }),
      this.prisma.assignment.count({ where }),
    ]);
    const now = new Date();
    return paged(
      rows.map(({ submissions, ...a }) => {
        const s = submissions[0] ?? null;
        return {
          ...view(a),
          myStatus: studentStatus(a, s, now),
          myMarks: s?.status === 'reviewed' ? dec(s.marks) : null,
          submittedAt: s?.submittedAt ?? null,
        };
      }),
      total,
      q,
    );
  }

  async studentDetail(ctx: AccessContext, id: string) {
    const a = await this.studentAssignment(ctx, id);
    const s = await this.prisma.assignmentSubmission.findUnique({
      where: { assignmentId_studentId: { assignmentId: id, studentId: ctx.userId } },
      select: SUBMISSION_SELECT,
    });
    const now = new Date();
    const pastDue = a.dueAt < now;
    const canSubmit =
      (!pastDue || a.allowLate) &&
      (!s || s.status === 'returned' || (a.allowResubmit && s.status === 'submitted'));
    return {
      ...view(a),
      myStatus: studentStatus(a, s, now),
      submission: s
        ? { ...subView(s), marks: s.status === 'reviewed' ? dec(s.marks) : null }
        : null,
      canSubmit,
      serverNow: now.toISOString(),
    };
  }

  async submit(ctx: AccessContext, id: string, dto: SubmitAssignmentDto, requestId?: string) {
    const a = await this.studentAssignment(ctx, id);
    const fileIds = [...new Set(dto.fileIds ?? [])];
    if (!fileIds.length && !dto.answerText?.trim()) {
      throw ApiError.unprocessable('EMPTY_SUBMISSION', 'Attach a file or write your answer');
    }
    for (const f of fileIds) await this.files.assertOwnUpload(ctx, f, false);
    const now = new Date();
    const late = a.dueAt < now;
    if (late && !a.allowLate) throw ApiError.conflict('DEADLINE_PASSED', 'The due date has passed');
    return this.prisma.$transaction(async (tx) => {
      // Row lock: two taps on "Submit" cannot create two versions
      await tx.$executeRaw`SELECT id FROM assignments WHERE id = ${id}::uuid FOR UPDATE`;
      const cur = await tx.assignmentSubmission.findUnique({
        where: { assignmentId_studentId: { assignmentId: id, studentId: ctx.userId } },
        select: { id: true, status: true, version: true },
      });
      if (cur && !(cur.status === 'returned' || (a.allowResubmit && cur.status === 'submitted'))) {
        throw ApiError.conflict('ALREADY_SUBMITTED', 'You have already submitted this assignment');
      }
      const data = {
        answerText: dto.answerText ?? null,
        submittedAt: now,
        isLate: late,
        status: 'submitted' as const,
        marks: null,
        gradedAt: null,
        gradedById: null,
      };
      const s = cur
        ? await tx.assignmentSubmission.update({
            where: { id: cur.id },
            data: { ...data, version: cur.version + 1 },
            select: { id: true },
          })
        : await tx.assignmentSubmission.create({
            data: { ...data, assignmentId: id, studentId: ctx.userId },
            select: { id: true },
          });
      await tx.assignmentSubmissionFile.deleteMany({ where: { submissionId: s.id } });
      if (fileIds.length)
        await tx.assignmentSubmissionFile.createMany({
          data: fileIds.map((fileId) => ({ submissionId: s.id, fileId })),
        });
      await this.log(
        ctx,
        tx,
        cur ? 'lms.submission.resubmitted' : 'lms.submission.created',
        'assignment_submission',
        s.id,
        { after: { assignmentId: id, fileIds, late, version: (cur?.version ?? 0) + 1 } },
        requestId,
      );
      const owner = await tx.assignment.findUniqueOrThrow({
        where: { id },
        select: { createdById: true, batch: { select: { branchId: true } } },
      });
      await this.notifications.send(tx, {
        template: 'submission.received',
        vars: { title: a.title },
        instituteId: ctx.instituteId,
        branchId: owner.batch.branchId,
        to: { userIds: [owner.createdById] },
        data: { kind: 'submission', assignmentId: id, submissionId: s.id },
      });
      const full = await tx.assignmentSubmission.findUniqueOrThrow({
        where: { id: s.id },
        select: SUBMISSION_SELECT,
      });
      return subView(full);
    });
  }
}
