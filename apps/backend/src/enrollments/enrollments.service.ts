import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { batchScopeWhere } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import type {
  CreateEnrollmentDto,
  EnrollmentListQueryDto,
  EnrollmentStatusDto,
} from './enrollments.dto';

const ENROLLMENT_SELECT = {
  id: true,
  status: true,
  source: true,
  enrolledOn: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, code: true } },
  batch: { select: { id: true, code: true, name: true, status: true } },
  student: { select: { userId: true, studentCode: true, fullName: true } },
  feeAccount: {
    select: { id: true, netAmount: true, paidAmount: true, balanceAmount: true, status: true },
  },
} satisfies Prisma.StudentEnrollmentSelect;

type EnrollmentRow = Prisma.StudentEnrollmentGetPayload<{ select: typeof ENROLLMENT_SELECT }>;

function view(e: EnrollmentRow) {
  return {
    id: e.id,
    status: e.status,
    source: e.source,
    enrolledOn: e.enrolledOn.toISOString().slice(0, 10),
    branch: e.branch,
    batch: e.batch,
    student: {
      id: e.student.userId,
      studentCode: e.student.studentCode,
      fullName: e.student.fullName,
    },
    feeAccount: e.feeAccount && {
      id: e.feeAccount.id,
      netAmount: e.feeAccount.netAmount.toFixed(2),
      paidAmount: e.feeAccount.paidAmount.toFixed(2),
      balanceAmount: e.feeAccount.balanceAmount.toFixed(2),
      status: e.feeAccount.status,
    },
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

/**
 * Student ko batch mein jodna. Fee plan + EMI schedule Step 3 (fees module) mein
 * isi enrollment se judega - tab tak feeAccount null rehta hai.
 */
@Injectable()
export class EnrollmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private scopeWhere(ctx: AccessContext): Prisma.StudentEnrollmentWhereInput {
    return { instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) };
  }

  async list(ctx: AccessContext, q: EnrollmentListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: q.branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
    }
    const where: Prisma.StudentEnrollmentWhereInput = {
      AND: [
        this.scopeWhere(ctx),
        q.branchId ? { branchId: q.branchId } : {},
        q.batchId ? { batchId: q.batchId } : {},
        q.studentId ? { studentId: q.studentId } : {},
        q.status ? { status: q.status } : {},
        q.q
          ? {
              student: {
                OR: [
                  { fullName: { contains: q.q, mode: 'insensitive' } },
                  { studentCode: { contains: q.q, mode: 'insensitive' } },
                ],
              },
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentEnrollment.findMany({
        where,
        select: ENROLLMENT_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.studentEnrollment.count({ where }),
    ]);
    return paged(rows.map(view), total, q);
  }

  private async getScoped(ctx: AccessContext, id: string) {
    const e = await this.prisma.studentEnrollment.findFirst({
      where: { AND: [this.scopeWhere(ctx), { id }] },
      select: ENROLLMENT_SELECT,
    });
    if (!e) throw ApiError.notFound('Enrollment not found');
    return e;
  }

  async create(ctx: AccessContext, dto: CreateEnrollmentDto, requestId?: string) {
    // Batch actor ke scope mein (BA: apni branch)
    const batch = await this.prisma.batch.findFirst({
      where: { AND: [batchScopeWhere(ctx), { id: dto.batchId }] },
      select: { id: true, branchId: true, status: true, capacity: true },
    });
    if (!batch) throw ApiError.notFound('Batch not found');
    if (batch.status !== 'upcoming' && batch.status !== 'running') {
      throw ApiError.unprocessable(
        'BATCH_CLOSED',
        'Students can join only upcoming or running batches',
      );
    }
    // Student isi institute ka admitted student (doosri branch ka bhi ho sakta hai)
    const student = await this.prisma.studentProfile.findFirst({
      where: { userId: dto.studentId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true },
    });
    if (!student) throw ApiError.notFound('Student not found');

    const id = await this.prisma.$transaction(async (tx) => {
      // Batch row lock: ek saath kai admissions mein capacity paar na ho
      await tx.$queryRaw`SELECT id FROM batches WHERE id = ${batch.id}::uuid FOR UPDATE`;
      const existing = await tx.studentEnrollment.findUnique({
        where: { batchId_studentId: { batchId: batch.id, studentId: student.userId } },
        select: { id: true, status: true },
      });
      if (existing?.status === 'active') {
        throw ApiError.conflict('ALREADY_ENROLLED', 'Student is already in this batch');
      }
      if (batch.capacity !== null) {
        const active = await tx.studentEnrollment.count({
          where: { batchId: batch.id, status: 'active' },
        });
        if (active >= batch.capacity) {
          throw ApiError.conflict('BATCH_FULL', `Batch is full (${batch.capacity} seats)`);
        }
      }
      let enrollmentId: string;
      if (existing) {
        // Pehle drop/complete hua tha: wahi row dobara active (unique batch+student)
        await tx.studentEnrollment.update({
          where: { id: existing.id },
          data: { status: 'active', enrolledOn: new Date() },
        });
        enrollmentId = existing.id;
      } else {
        const e = await tx.studentEnrollment.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: batch.branchId,
            batchId: batch.id,
            studentId: student.userId,
            source: 'counter',
          },
          select: { id: true },
        });
        enrollmentId = e.id;
      }
      await this.audit.log(
        {
          action: existing ? 'enrollment.reactivated' : 'enrollment.created',
          entityType: 'enrollment',
          entityId: enrollmentId,
          instituteId: ctx.instituteId,
          branchId: batch.branchId,
          actorUserId: ctx.userId,
          after: { studentId: student.userId, batchId: batch.id },
          requestId,
        },
        tx,
      );
      return enrollmentId;
    });
    return view(await this.getScoped(ctx, id));
  }

  /** Drop / complete. Pending fees jawab mein dikhti hai (fees cancel/refund fees module se). */
  async setStatus(ctx: AccessContext, id: string, dto: EnrollmentStatusDto, requestId?: string) {
    const e = await this.getScoped(ctx, id);
    if (e.status !== 'active') {
      throw ApiError.unprocessable('INVALID_STATUS_CHANGE', `Enrollment is already ${e.status}`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.studentEnrollment.update({ where: { id }, data: { status: dto.status } });
      await this.audit.log(
        {
          action: `enrollment.${dto.status}`,
          entityType: 'enrollment',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: e.branch.id,
          actorUserId: ctx.userId,
          before: { status: e.status },
          after: { status: dto.status, reason: dto.reason ?? null },
          requestId,
        },
        tx,
      );
    });
    const updated = view(await this.getScoped(ctx, id));
    return { ...updated, pendingFees: updated.feeAccount?.balanceAmount ?? '0.00' };
  }
}
