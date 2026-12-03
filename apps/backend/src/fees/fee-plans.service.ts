import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import type {
  CreateFeePlanDto,
  FeePlanListQueryDto,
  PlanInstallmentDto,
  UpdateFeePlanDto,
} from './fee-plans.dto';
import { fmt, money, ZERO } from './money';

const PLAN_SELECT = {
  id: true,
  name: true,
  totalAmount: true,
  installmentCount: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  course: { select: { id: true, code: true, title: true, branchId: true } },
  installments: {
    select: { seq: true, dueAfterDays: true, amount: true },
    orderBy: { seq: 'asc' },
  },
} satisfies Prisma.FeePlanSelect;

type PlanRow = Prisma.FeePlanGetPayload<{ select: typeof PLAN_SELECT }>;

const view = (p: PlanRow) => ({
  ...p,
  totalAmount: fmt(p.totalAmount),
  installments: p.installments.map((i) => ({ ...i, amount: fmt(i.amount) })),
});

/**
 * EMI template ke niyam:
 *  seq 1..n bina gap, dueAfterDays seq ke saath badhta (ya barabar), total = sab EMI ka jod
 */
export function validateInstallments(total: number, items: PlanInstallmentDto[]) {
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  const seqOk = sorted.every((i, idx) => i.seq === idx + 1);
  if (!seqOk) {
    throw ApiError.unprocessable('INVALID_INSTALLMENTS', 'seq must be 1, 2, 3 ... without gaps', [
      { field: 'installments', issue: 'seq' },
    ]);
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].dueAfterDays < sorted[i - 1].dueAfterDays) {
      throw ApiError.unprocessable(
        'INVALID_INSTALLMENTS',
        'A later installment cannot be due before an earlier one',
        [{ field: 'installments', issue: 'order', seq: sorted[i].seq }],
      );
    }
  }
  const sum = sorted.reduce((s, i) => s.add(money(i.amount)), ZERO);
  if (!sum.eq(money(total))) {
    throw ApiError.unprocessable(
      'INSTALLMENT_TOTAL_MISMATCH',
      `Installments add up to ${fmt(sum)} but totalAmount is ${money(total).toFixed(2)}`,
      [{ field: 'installments', issue: 'sum', expected: money(total).toFixed(2), got: fmt(sum) }],
    );
  }
  return sorted;
}

/**
 * Fee plans course ke saath. SA sab; Branch Admin sirf apni branch ke course ke plan
 * (shared course = sab branches, sirf SA).
 */
@Injectable()
export class FeePlansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(ctx: AccessContext, q: FeePlanListQueryDto) {
    const where: Prisma.FeePlanWhereInput = {
      instituteId: ctx.instituteId,
      course: {
        deletedAt: null,
        ...(ctx.branchScope === 'all'
          ? {}
          : { OR: [{ branchId: null }, { branchId: { in: [...ctx.branchScope] } }] }),
      },
      ...(q.courseId ? { courseId: q.courseId } : {}),
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.feePlan.findMany({
        where,
        select: PLAN_SELECT,
        orderBy: [{ courseId: 'asc' }, { totalAmount: 'asc' }],
        ...skipTake(q),
      }),
      this.prisma.feePlan.count({ where }),
    ]);
    return paged(rows.map(view), total, q);
  }

  async get(ctx: AccessContext, id: string) {
    const p = await this.prisma.feePlan.findFirst({
      where: { id, instituteId: ctx.instituteId },
      select: PLAN_SELECT,
    });
    if (!p) throw ApiError.notFound('Fee plan not found');
    if (
      ctx.branchScope !== 'all' &&
      p.course.branchId &&
      !ctx.branchScope.includes(p.course.branchId)
    ) {
      throw ApiError.notFound('Fee plan not found');
    }
    return view(p);
  }

  /** Shared course ke plan sirf SA; branch course ke plan usi branch ka admin */
  private assertCourseEditable(ctx: AccessContext, branchId: string | null) {
    if (ctx.branchScope === 'all') return;
    if (branchId === null) {
      throw ApiError.forbidden(
        'This course is shared by all branches; only Super Admin can change its fee plans',
        'COURSE_SHARED',
      );
    }
    if (!ctx.branchScope.includes(branchId)) throw ApiError.notFound('Course not found');
  }

  async create(ctx: AccessContext, dto: CreateFeePlanDto, requestId?: string) {
    const course = await this.prisma.course.findFirst({
      where: { id: dto.courseId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, status: true, branchId: true },
    });
    if (!course) throw ApiError.notFound('Course not found');
    this.assertCourseEditable(ctx, course.branchId);
    if (course.status === 'archived') {
      throw ApiError.unprocessable(
        'COURSE_ARCHIVED',
        'Cannot add a fee plan to an archived course',
      );
    }
    const items = validateInstallments(dto.totalAmount, dto.installments);
    const id = await this.prisma.$transaction(async (tx) => {
      const p = await tx.feePlan.create({
        data: {
          instituteId: ctx.instituteId,
          courseId: course.id,
          name: dto.name,
          totalAmount: money(dto.totalAmount),
          installmentCount: items.length,
          installments: {
            create: items.map((i) => ({
              seq: i.seq,
              dueAfterDays: i.dueAfterDays,
              amount: money(i.amount),
            })),
          },
        },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: 'fee_plan.created',
          entityType: 'fee_plan',
          entityId: p.id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          after: {
            courseId: course.id,
            name: dto.name,
            totalAmount: money(dto.totalAmount).toFixed(2),
            installments: items.length,
          },
          requestId,
        },
        tx,
      );
      return p.id;
    });
    return this.get(ctx, id);
  }

  async update(ctx: AccessContext, id: string, dto: UpdateFeePlanDto, requestId?: string) {
    const before = await this.get(ctx, id);
    this.assertCourseEditable(ctx, before.course.branchId);
    if ((dto.installments === undefined) !== (dto.totalAmount === undefined)) {
      throw ApiError.unprocessable(
        'INVALID_INSTALLMENTS',
        'Send totalAmount and installments together',
      );
    }
    const items =
      dto.installments && dto.totalAmount !== undefined
        ? validateInstallments(dto.totalAmount, dto.installments)
        : undefined;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM fee_plans WHERE id = ${id}::uuid FOR UPDATE`;
      if (items) {
        // Sirf template badalta hai; students ke fee_installments alag copy hain
        await tx.feePlanInstallment.deleteMany({ where: { feePlanId: id } });
        await tx.feePlanInstallment.createMany({
          data: items.map((i) => ({
            feePlanId: id,
            seq: i.seq,
            dueAfterDays: i.dueAfterDays,
            amount: money(i.amount),
          })),
        });
      }
      await tx.feePlan.update({
        where: { id },
        data: {
          name: dto.name,
          isActive: dto.isActive,
          ...(items && dto.totalAmount !== undefined
            ? { totalAmount: money(dto.totalAmount), installmentCount: items.length }
            : {}),
        },
      });
      await this.audit.log(
        {
          action: items ? 'fee_plan.amount_changed' : 'fee_plan.updated',
          entityType: 'fee_plan',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: {
            name: before.name,
            isActive: before.isActive,
            totalAmount: before.totalAmount,
            installments: before.installments,
          },
          after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }
}
