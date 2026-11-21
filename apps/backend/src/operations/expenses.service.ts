import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { localYmd } from '../fees/local-time';
import { fmt, money, parseYmd, ZERO } from '../fees/money';
import type { Prisma } from '../generated/prisma/client';
import type {
  CreateExpenseDto,
  ExpenseQueryDto,
  UpdateExpenseDto,
  VoidExpenseDto,
} from './operations.dto';

const ymd = (d: Date) => d.toISOString().slice(0, 10);

const SELECT = {
  id: true,
  category: true,
  amount: true,
  spentOn: true,
  description: true,
  billFileId: true,
  createdAt: true,
  deletedAt: true,
  branch: { select: { id: true, code: true, name: true } },
  recordedBy: { select: { id: true, email: true, phone: true } },
} satisfies Prisma.ExpenseSelect;

type Row = Prisma.ExpenseGetPayload<{ select: typeof SELECT }>;
const view = (e: Row) => ({ ...e, amount: fmt(e.amount), spentOn: ymd(e.spentOn) });

/**
 * Branch expenses (foundation; poora finance Phase 9). Delete nahi hota: SA "void" karta hai
 * (deleted_at + reason audit). Salary/payroll yahan nahi.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async today(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: { timezone: true },
    });
    return localYmd(s?.timezone ?? 'Asia/Kolkata');
  }

  private async checkDate(instituteId: string, day: string) {
    const today = await this.today(instituteId);
    if (day > today) throw ApiError.unprocessable('FUTURE_DATE', 'Expense date is in the future');
    if (Date.parse(today) - Date.parse(day) > 366 * 86_400_000) {
      throw ApiError.unprocessable('TOO_OLD', 'Expense older than one year');
    }
  }

  async list(ctx: AccessContext, q: ExpenseQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({
        where: { id: q.branchId },
        select: { id: true, instituteId: true },
      });
      assertBranchInScope(ctx, b);
    }
    const where: Prisma.ExpenseWhereInput = {
      instituteId: ctx.instituteId,
      deletedAt: null,
      branchId: q.branchId ?? branchIdsWhere(ctx),
      ...(q.category ? { category: q.category } : {}),
      ...(q.from || q.to
        ? {
            spentOn: {
              ...(q.from ? { gte: parseYmd(q.from) } : {}),
              ...(q.to ? { lte: parseYmd(q.to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total, sum, byCat] = await this.prisma.$transaction([
      this.prisma.expense.findMany({
        where,
        select: SELECT,
        orderBy: [{ spentOn: 'desc' }, { createdAt: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true } }),
      this.prisma.expense.groupBy({
        by: ['category'],
        where,
        _sum: { amount: true },
        _count: { _all: true },
        orderBy: { category: 'asc' },
      }),
    ]);
    return {
      ...paged(rows.map(view), total, q),
      totals: {
        amount: fmt(sum._sum.amount ?? ZERO),
        byCategory: byCat.map((c) => ({
          category: c.category,
          amount: fmt(c._sum?.amount ?? ZERO),
          count: (c._count as { _all: number })._all,
        })),
      },
    };
  }

  private async findScoped(ctx: AccessContext, id: string) {
    const e = await this.prisma.expense.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null, branchId: branchIdsWhere(ctx) },
      select: SELECT,
    });
    if (!e) throw ApiError.notFound('Expense not found');
    return e;
  }

  async create(ctx: AccessContext, dto: CreateExpenseDto, rid?: string) {
    const b = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, deletedAt: null },
      select: { id: true, instituteId: true },
    });
    assertBranchInScope(ctx, b);
    await this.checkDate(ctx.instituteId, dto.spentOn);
    if (dto.billFileId) {
      const f = await this.prisma.file.findFirst({
        where: { id: dto.billFileId, instituteId: ctx.instituteId, deletedAt: null },
        select: { id: true },
      });
      if (!f) throw ApiError.notFound('Bill file not found');
    }
    const amount = money(dto.amount);
    const id = await this.prisma.$transaction(async (tx) => {
      const e = await tx.expense.create({
        data: {
          instituteId: ctx.instituteId,
          branchId: b.id,
          category: dto.category,
          amount,
          spentOn: parseYmd(dto.spentOn),
          description: dto.description ?? null,
          billFileId: dto.billFileId ?? null,
          recordedById: ctx.userId,
        },
        select: { id: true },
      });
      await this.audit.log(
        {
          action: 'expense.created',
          entityType: 'expense',
          entityId: e.id,
          instituteId: ctx.instituteId,
          branchId: b.id,
          actorUserId: ctx.userId,
          after: { category: dto.category, amount: fmt(amount), spentOn: dto.spentOn },
          requestId: rid,
        },
        tx,
      );
      return e.id;
    });
    return view(await this.findScoped(ctx, id));
  }

  async update(ctx: AccessContext, id: string, dto: UpdateExpenseDto, rid?: string) {
    const e = await this.findScoped(ctx, id);
    if (dto.spentOn) await this.checkDate(ctx.instituteId, dto.spentOn);
    await this.prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id },
        data: {
          category: dto.category,
          amount: dto.amount !== undefined ? money(dto.amount) : undefined,
          spentOn: dto.spentOn ? parseYmd(dto.spentOn) : undefined,
          description: dto.description,
        },
      });
      await this.audit.log(
        {
          action: 'expense.updated',
          entityType: 'expense',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: e.branch.id,
          actorUserId: ctx.userId,
          before: {
            category: e.category,
            amount: fmt(e.amount),
            spentOn: ymd(e.spentOn),
            description: e.description,
          },
          after: {
            category: dto.category,
            amount: dto.amount !== undefined ? fmt(money(dto.amount)) : undefined,
            spentOn: dto.spentOn,
            description: dto.description,
            reason: dto.reason,
          },
          requestId: rid,
        },
        tx,
      );
    });
    return view(await this.findScoped(ctx, id));
  }

  async void(ctx: AccessContext, id: string, dto: VoidExpenseDto, rid?: string) {
    const e = await this.findScoped(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id }, data: { deletedAt: new Date() } });
      await this.audit.log(
        {
          action: 'expense.voided',
          entityType: 'expense',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: e.branch.id,
          actorUserId: ctx.userId,
          before: { category: e.category, amount: fmt(e.amount), spentOn: ymd(e.spentOn) },
          after: { reason: dto.reason },
          requestId: rid,
        },
        tx,
      );
    });
  }
}
