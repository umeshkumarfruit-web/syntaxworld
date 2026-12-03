import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { nextBatchCode } from './batch-code';
import { instituteToday, statusForDates } from './batch-status';
import { activeAssignmentWhere, batchScopeWhere, today } from './batch-scope';
import type {
  AssignTrainerDto,
  BatchListQueryDto,
  BatchStatusKey,
  CreateBatchDto,
  ScheduleDto,
  UpdateBatchDto,
} from './batches.dto';

type Tx = Prisma.TransactionClient;

const BATCH_SELECT = {
  id: true,
  code: true,
  name: true,
  startDate: true,
  endDate: true,
  capacity: true,
  schedule: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, code: true, name: true } },
  courses: { select: { course: { select: { id: true, code: true, title: true } } } },
  _count: { select: { enrollments: { where: { status: 'active' } } } },
  onlineAdmission: true,
  onlineFeePlan: { select: { id: true, name: true, totalAmount: true, courseId: true } },
} satisfies Prisma.BatchSelect;

type BatchRow = Prisma.BatchGetPayload<{ select: typeof BATCH_SELECT }>;

const dateOnly = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null;

/** Status sirf aage badhta hai: upcoming -> running -> completed; cancel upcoming/running se */
const TRANSITIONS: Record<BatchStatusKey, BatchStatusKey[]> = {
  upcoming: ['running', 'cancelled'],
  running: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

function assertSchedule(s: ScheduleDto | undefined) {
  if (s && s.start >= s.end) {
    throw ApiError.unprocessable('INVALID_SCHEDULE', 'Schedule end time must be after start time');
  }
}
@Injectable()
export class BatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(b: BatchRow) {
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      startDate: dateOnly(b.startDate),
      endDate: dateOnly(b.endDate),
      capacity: b.capacity,
      enrolledCount: b._count.enrollments,
      schedule: b.schedule,
      status: b.status,
      branch: b.branch,
      courses: b.courses.map((c) => c.course),
      onlineAdmission: b.onlineAdmission,
      onlineFeePlan: b.onlineFeePlan
        ? { ...b.onlineFeePlan, totalAmount: b.onlineFeePlan.totalAmount.toFixed(2) }
        : null,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    };
  }

  async findScoped(ctx: AccessContext, id: string) {
    const b = await this.prisma.batch.findFirst({
      where: { AND: [batchScopeWhere(ctx), { id }] },
      select: BATCH_SELECT,
    });
    if (!b) throw ApiError.notFound('Batch not found');
    return b;
  }

  /** Batch mein sirf shared ya usi branch ke courses */
  private async assertCourses(
    tx: Tx,
    ctx: AccessContext,
    courseIds: string[] | undefined,
    branchId: string,
  ) {
    if (!courseIds?.length) return;
    const n = await tx.course.count({
      where: {
        id: { in: courseIds },
        instituteId: ctx.instituteId,
        deletedAt: null,
        OR: [{ branchId: null }, { branchId }],
      },
    });
    if (n !== courseIds.length) throw ApiError.notFound('Course not found');
  }

  async list(ctx: AccessContext, q: BatchListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: q.branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
    }
    const where: Prisma.BatchWhereInput = {
      AND: [
        batchScopeWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.status ? { status: q.status } : {},
        q.courseId ? { courses: { some: { courseId: q.courseId } } } : {},
        q.q
          ? {
              OR: [
                { name: { contains: q.q, mode: 'insensitive' } },
                { code: { contains: q.q, mode: 'insensitive' } },
              ],
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.batch.findMany({
        where,
        select: BATCH_SELECT,
        orderBy: [{ startDate: 'desc' }, { code: 'asc' }],
        ...skipTake(q),
      }),
      this.prisma.batch.count({ where }),
    ]);
    return paged(
      rows.map((r) => this.view(r)),
      total,
      q,
    );
  }

  async get(ctx: AccessContext, id: string) {
    const b = await this.findScoped(ctx, id);
    const trainers = await this.prisma.trainerAssignment.findMany({
      where: { batchId: id, OR: [{ toDate: null }, { toDate: { gte: today() } }] },
      select: {
        id: true,
        fromDate: true,
        toDate: true,
        course: { select: { id: true, title: true } },
        trainer: { select: { userId: true, fullName: true } },
      },
      orderBy: { fromDate: 'asc' },
    });
    return {
      ...this.view(b),
      trainers: trainers.map((t) => ({
        assignmentId: t.id,
        trainerId: t.trainer.userId,
        fullName: t.trainer.fullName,
        course: t.course,
        fromDate: dateOnly(t.fromDate),
        toDate: dateOnly(t.toDate),
      })),
    };
  }

  async create(ctx: AccessContext, dto: CreateBatchDto, requestId?: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, deletedAt: null, isActive: true },
      select: { id: true, instituteId: true },
    });
    assertBranchInScope(ctx, branch);
    assertSchedule(dto.schedule);
    if (dto.endDate && dto.endDate < dto.startDate) {
      throw ApiError.unprocessable('INVALID_DATES', 'endDate must be on or after startDate');
    }
    const localToday = await instituteToday(this.prisma, ctx.instituteId);
    const startDate = new Date(dto.startDate);
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    // Auto code: race mein unique toot sakta hai -> dobara number lo (3 baar)
    for (let attempt = 0; ; attempt++) {
      let code = dto.code;
      try {
        const id = await this.prisma.$transaction(async (tx) => {
          await this.assertCourses(tx, ctx, dto.courseIds, branch.id);
          if (!code) {
            const first = dto.courseIds?.length
              ? await tx.course.findUnique({
                  where: { id: dto.courseIds[0] },
                  select: { code: true },
                })
              : null;
            code = await nextBatchCode(tx, branch.id, first?.code ?? null);
          }
          const b = await tx.batch.create({
            data: {
              instituteId: ctx.instituteId,
              branchId: branch.id,
              code,
              name: dto.name,
              startDate,
              endDate,
              status: statusForDates(startDate, endDate, localToday),
              capacity: dto.capacity ?? null,
              schedule: dto.schedule ? { ...dto.schedule } : Prisma.JsonNull,
              courses: dto.courseIds?.length
                ? { create: dto.courseIds.map((courseId) => ({ courseId })) }
                : undefined,
            },
            select: { id: true, code: true, name: true },
          });
          await this.audit.log(
            {
              action: 'batch.created',
              entityType: 'batch',
              entityId: b.id,
              instituteId: ctx.instituteId,
              branchId: branch.id,
              actorUserId: ctx.userId,
              after: { code: b.code, name: b.name, courseIds: dto.courseIds ?? [] },
              requestId,
            },
            tx,
          );
          return b.id;
        });
        return this.get(ctx, id);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          if (!dto.code && attempt < 2) continue;
          throw ApiError.conflict(
            'BATCH_CODE_TAKEN',
            `Batch code ${code} already exists in this branch`,
          );
        }
        throw e;
      }
    }
  }

  async update(ctx: AccessContext, id: string, dto: UpdateBatchDto, requestId?: string) {
    const before = await this.findScoped(ctx, id);
    assertSchedule(dto.schedule);
    if (
      dto.status &&
      dto.status !== before.status &&
      !TRANSITIONS[before.status].includes(dto.status)
    ) {
      throw ApiError.unprocessable(
        'INVALID_STATUS_CHANGE',
        `Batch status cannot change from ${before.status} to ${dto.status}`,
      );
    }
    const start = dateOnly(before.startDate) as string;
    if (dto.endDate && dto.endDate < start) {
      throw ApiError.unprocessable('INVALID_DATES', 'endDate must be on or after startDate');
    }
    if (dto.capacity !== undefined && dto.capacity < before._count.enrollments) {
      throw ApiError.unprocessable(
        'CAPACITY_BELOW_ENROLLED',
        `Capacity cannot be less than ${before._count.enrollments} enrolled students`,
      );
    }
    const onlineOn = dto.onlineAdmission ?? before.onlineAdmission;
    const planId =
      dto.onlineFeePlanId !== undefined ? dto.onlineFeePlanId : (before.onlineFeePlan?.id ?? null);
    if (onlineOn && !planId) {
      throw ApiError.unprocessable(
        'ONLINE_FEE_PLAN_REQUIRED',
        'Choose the fee plan (price) before turning on online admission',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await this.assertCourses(tx, ctx, dto.courseIds, before.branch.id);
      await tx.batch.update({
        where: { id },
        data: {
          name: dto.name,
          endDate: dto.endDate ? new Date(dto.endDate) : undefined,
          capacity: dto.capacity,
          schedule: dto.schedule ? { ...dto.schedule } : undefined,
          status: dto.status,
          onlineAdmission: dto.onlineAdmission,
          onlineFeePlanId: dto.onlineFeePlanId,
        },
      });
      if (dto.courseIds) {
        await tx.batchCourse.deleteMany({ where: { batchId: id } });
        if (dto.courseIds.length) {
          await tx.batchCourse.createMany({
            data: dto.courseIds.map((courseId) => ({ batchId: id, courseId })),
          });
        }
      }
      await this.assertOnlineAdmission(tx, ctx, id);
      await this.audit.log(
        {
          action:
            dto.status && dto.status !== before.status ? `batch.${dto.status}` : 'batch.updated',
          entityType: 'batch',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: before.branch.id,
          actorUserId: ctx.userId,
          before: {
            name: before.name,
            status: before.status,
            capacity: before.capacity,
            endDate: dateOnly(before.endDate),
            schedule: before.schedule,
            courseIds: before.courses.map((c) => c.course.id),
          } as Prisma.InputJsonValue,
          after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }

  /**
   * Online admission ON ho toh: fee plan isi institute ka, active, aur batch ke kisi course ka ho.
   * (Update ke baad, usi transaction mein - courseIds badle hon toh bhi sahi jaanch.)
   */
  private async assertOnlineAdmission(tx: Tx, ctx: AccessContext, id: string) {
    const b = await tx.batch.findUniqueOrThrow({
      where: { id },
      select: { onlineAdmission: true, onlineFeePlanId: true },
    });
    if (!b.onlineAdmission && !b.onlineFeePlanId) return;
    if (!b.onlineFeePlanId) {
      throw ApiError.unprocessable(
        'ONLINE_FEE_PLAN_REQUIRED',
        'Choose the fee plan (price) before turning on online admission',
      );
    }
    const plan = await tx.feePlan.findFirst({
      where: { id: b.onlineFeePlanId, instituteId: ctx.instituteId },
      select: { isActive: true, courseId: true },
    });
    if (!plan) throw ApiError.notFound('Fee plan not found');
    if (b.onlineAdmission && !plan.isActive) {
      throw ApiError.unprocessable('FEE_PLAN_INACTIVE', 'This fee plan is not active');
    }
    const linked = await tx.batchCourse.findUnique({
      where: { batchId_courseId: { batchId: id, courseId: plan.courseId } },
    });
    if (!linked) {
      throw ApiError.unprocessable(
        'FEE_PLAN_COURSE_MISMATCH',
        "The fee plan's course is not part of this batch",
      );
    }
  }

  async assignTrainer(ctx: AccessContext, id: string, dto: AssignTrainerDto, requestId?: string) {
    const b = await this.findScoped(ctx, id);
    if (b.status === 'completed' || b.status === 'cancelled') {
      throw ApiError.unprocessable('BATCH_CLOSED', 'Cannot assign trainers to a closed batch');
    }
    // Trainer: isi institute ka, active, staff profile wala, aur ISI branch mein trainer role
    const trainer = await this.prisma.staffProfile.findFirst({
      where: {
        userId: dto.trainerId,
        instituteId: ctx.instituteId,
        deletedAt: null,
        user: {
          status: 'active',
          deletedAt: null,
          roles: { some: { branchId: b.branch.id, role: { key: 'trainer' } } },
        },
      },
      select: { userId: true, fullName: true },
    });
    if (!trainer) {
      throw ApiError.unprocessable(
        'TRAINER_NOT_IN_BRANCH',
        "Trainer must be an active trainer of this batch's branch",
      );
    }
    if (dto.courseId && !b.courses.some((c) => c.course.id === dto.courseId)) {
      throw ApiError.unprocessable('COURSE_NOT_IN_BATCH', 'Course is not part of this batch');
    }
    const fromDate = dto.fromDate ? new Date(dto.fromDate) : today();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM batches WHERE id = ${id}::uuid FOR UPDATE`;
      const dup = await tx.trainerAssignment.count({
        where: {
          batchId: id,
          trainerId: trainer.userId,
          courseId: dto.courseId ?? null,
          OR: [{ toDate: null }, { toDate: { gte: today() } }],
        },
      });
      if (dup > 0) {
        throw ApiError.conflict('ALREADY_ASSIGNED', 'Trainer is already assigned to this batch');
      }
      const a = await tx.trainerAssignment.create({
        data: { batchId: id, trainerId: trainer.userId, courseId: dto.courseId ?? null, fromDate },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: 'batch.trainer_assigned',
          entityType: 'batch',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: b.branch.id,
          actorUserId: ctx.userId,
          after: { assignmentId: a.id, trainerId: trainer.userId, courseId: dto.courseId ?? null },
          requestId,
        },
        tx,
      );
      return {
        assignmentId: a.id,
        trainerId: trainer.userId,
        fullName: trainer.fullName,
        courseId: dto.courseId ?? null,
        fromDate: dateOnly(fromDate),
      };
    });
  }

  /** History rehti hai: sirf to_date lagti hai (kal tak), row delete nahi hoti */
  async unassignTrainer(ctx: AccessContext, id: string, assignmentId: string, requestId?: string) {
    const b = await this.findScoped(ctx, id);
    const a = await this.prisma.trainerAssignment.findFirst({
      where: {
        id: assignmentId,
        batchId: id,
        OR: [{ toDate: null }, { toDate: { gte: today() } }],
      },
      select: { id: true, trainerId: true },
    });
    if (!a) throw ApiError.notFound('Active assignment not found');
    const yesterday = new Date(today().getTime() - 86_400_000);
    await this.prisma.$transaction(async (tx) => {
      await tx.trainerAssignment.update({ where: { id: a.id }, data: { toDate: yesterday } });
      await this.audit.log(
        {
          action: 'batch.trainer_removed',
          entityType: 'batch',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: b.branch.id,
          actorUserId: ctx.userId,
          before: { assignmentId: a.id, trainerId: a.trainerId },
          requestId,
        },
        tx,
      );
    });
  }

  /** Attendance list ke liye. Trainer ko sirf naam/ID/photo. */
  async students(ctx: AccessContext, id: string) {
    await this.findScoped(ctx, id);
    const full = ctx.permissions.has('students.update');
    const rows = await this.prisma.studentEnrollment.findMany({
      where: { batchId: id, status: 'active', student: { deletedAt: null } },
      select: {
        id: true,
        enrolledOn: true,
        student: {
          select: {
            userId: true,
            studentCode: true,
            fullName: true,
            photoFileId: true,
            user: { select: { phone: true } },
          },
        },
      },
      orderBy: { student: { fullName: 'asc' } },
    });
    return rows.map((r) => ({
      enrollmentId: r.id,
      enrolledOn: dateOnly(r.enrolledOn),
      id: r.student.userId,
      studentCode: r.student.studentCode,
      fullName: r.student.fullName,
      photoFileId: r.student.photoFileId,
      ...(full ? { phone: r.student.user.phone } : {}),
    }));
  }

  /** Doosre modules (attendance/LMS) ke liye: trainer is batch par abhi assigned hai? */
  async isTrainerOf(trainerId: string, batchId: string): Promise<boolean> {
    return (
      (await this.prisma.trainerAssignment.count({
        where: { batchId, ...activeAssignmentWhere(trainerId) },
      })) > 0
    );
  }
}
