import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope } from '../access/scope';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { localDayRange, localYmd } from '../fees/local-time';
import { fmt, type Money, money, parseYmd, ZERO } from '../fees/money';
import { AttendanceService } from '../attendance/attendance.service';

type Ids = string[] | null; // null = institute ki saari branches

const sumOf = (v: Money | null | undefined) => v ?? ZERO;

/**
 * Dashboard aur reports: saare numbers DB se, branch scope ke andar.
 * Paise wale hisse sirf `reports.finance` permission par.
 */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
  ) {}

  private async tz(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: { timezone: true },
    });
    return s?.timezone ?? 'Asia/Kolkata';
  }

  /** Request ka branchId (scope check ke saath) ya actor ka poora scope */
  private async branchIds(ctx: AccessContext, branchId?: string): Promise<Ids> {
    if (branchId) {
      const b = await this.prisma.branch.findFirst({
        where: { id: branchId, instituteId: ctx.instituteId, deletedAt: null },
        select: { id: true, instituteId: true },
      });
      assertBranchInScope(ctx, b);
      return [branchId];
    }
    return ctx.branchScope === 'all' ? null : [...ctx.branchScope];
  }

  private inIds(ids: Ids) {
    return ids ? { in: ids } : undefined;
  }

  /** Raw SQL ke liye: `AND col = ANY(ids)` */
  private sqlIds(col: string, ids: Ids) {
    return ids ? Prisma.sql`AND ${Prisma.raw(col)} = ANY(${ids}::uuid[])` : Prisma.empty;
  }

  private range(tz: string, from?: string, to?: string) {
    const today = localYmd(tz);
    const f = from ?? `${today.slice(0, 8)}01`;
    const t = to ?? today;
    if (f > t) throw ApiError.unprocessable('INVALID_RANGE', '"from" must be on or before "to"');
    return { from: f, to: t, start: localDayRange(tz, f).start, end: localDayRange(tz, t).end };
  }

  private async branchNames(instituteId: string) {
    const rows = await this.prisma.branch.findMany({
      where: { instituteId, deletedAt: null },
      select: { id: true, code: true, name: true, isActive: true },
      orderBy: { code: 'asc' },
    });
    return rows;
  }

  // ---------------------------------------------------------------- overview

  async overview(ctx: AccessContext, branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    const tz = await this.tz(ctx.instituteId);
    const inst = ctx.instituteId;
    const today = localDayRange(tz, localYmd(tz));
    const month = localDayRange(tz, `${localYmd(tz).slice(0, 8)}01`);
    const staffIn = (type: 'trainer' | 'branch_admin' | 'receptionist' | 'accountant') =>
      this.prisma.staffProfile.count({
        where: {
          instituteId: inst,
          staffType: type,
          deletedAt: null,
          user: {
            deletedAt: null,
            ...(ids ? { roles: { some: { branchId: { in: ids } } } } : {}),
          },
        },
      });

    const [
      branches,
      students,
      activeStudents,
      trainers,
      branchAdmins,
      courses,
      batches,
      admissionsToday,
      enrollToday,
      receptionists,
      accountants,
    ] = await Promise.all([
      this.prisma.branch.groupBy({
        by: ['isActive'],
        where: { instituteId: inst, deletedAt: null, id: this.inIds(ids) },
        _count: true,
      }),
      this.prisma.studentProfile.count({
        where: { instituteId: inst, deletedAt: null, homeBranchId: this.inIds(ids) },
      }),
      this.prisma.studentProfile.count({
        where: {
          instituteId: inst,
          deletedAt: null,
          homeBranchId: this.inIds(ids),
          enrollments: { some: { status: 'active' } },
        },
      }),
      staffIn('trainer'),
      staffIn('branch_admin'),
      this.prisma.course.groupBy({
        by: ['status'],
        where: { instituteId: inst, deletedAt: null },
        _count: true,
      }),
      this.prisma.batch.groupBy({
        by: ['status'],
        where: { instituteId: inst, deletedAt: null, branchId: this.inIds(ids) },
        _count: true,
      }),
      this.prisma.studentProfile.count({
        where: {
          instituteId: inst,
          homeBranchId: this.inIds(ids),
          createdAt: { gte: today.start, lt: today.end },
        },
      }),
      this.prisma.studentEnrollment.count({
        where: {
          instituteId: inst,
          branchId: this.inIds(ids),
          createdAt: { gte: today.start, lt: today.end },
        },
      }),
      staffIn('receptionist'),
      staffIn('accountant'),
    ]);

    const count = <T extends { _count: number }>(rows: T[], pick: (r: T) => boolean = () => true) =>
      rows.filter(pick).reduce((s, r) => s + r._count, 0);

    let finance: Record<string, string> | null = null;
    if (ctx.permissions.has('reports.finance')) {
      const todayYmd = localYmd(tz);
      const in7 = new Date(parseYmd(todayYmd).getTime() + 7 * 86_400_000);
      const [all, thisMonth, pending, refunded, todayPaid, upcoming] = await Promise.all([
        this.prisma.payment.aggregate({
          where: { instituteId: inst, branchId: this.inIds(ids), status: 'success' },
          _sum: { amount: true },
        }),
        this.prisma.payment.aggregate({
          where: {
            instituteId: inst,
            branchId: this.inIds(ids),
            status: 'success',
            receivedAt: { gte: month.start },
          },
          _sum: { amount: true },
        }),
        this.prisma.studentFeeAccount.aggregate({
          where: { instituteId: inst, branchId: this.inIds(ids), status: 'open' },
          _sum: { balanceAmount: true },
        }),
        this.prisma.refund.aggregate({
          where: { status: 'paid', payment: { instituteId: inst, branchId: this.inIds(ids) } },
          _sum: { amount: true },
        }),
        this.prisma.payment.aggregate({
          where: {
            instituteId: inst,
            branchId: this.inIds(ids),
            status: 'success',
            receivedAt: { gte: today.start, lt: today.end },
          },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.feeInstallment.aggregate({
          where: {
            status: { in: ['pending', 'partial'] },
            dueDate: { gte: parseYmd(todayYmd), lte: in7 },
            feeAccount: { instituteId: inst, branchId: this.inIds(ids), status: 'open' },
          },
          _sum: { amountDue: true, amountPaid: true },
          _count: true,
        }),
      ]);
      finance = {
        collectedToday: fmt(sumOf(todayPaid._sum.amount)),
        paymentsToday: String(todayPaid._count),
        upcomingInstallments7d: fmt(
          sumOf(upcoming._sum.amountDue).minus(sumOf(upcoming._sum.amountPaid)),
        ),
        upcomingInstallmentCount7d: String(upcoming._count),
        totalCollected: fmt(sumOf(all._sum.amount)),
        collectedThisMonth: fmt(sumOf(thisMonth._sum.amount)),
        pendingFees: fmt(sumOf(pending._sum.balanceAmount)),
        refundedTotal: fmt(sumOf(refunded._sum.amount)),
      };
    }

    return {
      asOf: localYmd(tz),
      timezone: tz,
      branches: {
        total: count(branches),
        active: count(branches, (r) => r.isActive),
        inactive: count(branches, (r) => !r.isActive),
      },
      students: { total: students, active: activeStudents },
      trainers,
      branchAdmins,
      employees: { receptionists, accountants },
      courses: {
        total: count(courses),
        published: count(courses, (r) => r.status === 'published'),
      },
      batches: {
        total: count(batches),
        running: count(batches, (r) => r.status === 'running'),
        upcoming: count(batches, (r) => r.status === 'upcoming'),
      },
      today: { admissions: admissionsToday, enrollments: enrollToday },
      finance,
      // attendance.read wale ko aaj ka asli hisaab (student sessions + staff check-in)
      attendance: ctx.permissions.has('attendance.read')
        ? await this.attendance.todaySummary(ctx, branchId)
        : null,
    };
  }

  // ------------------------------------------------------------------ trends

  async trends(ctx: AccessContext, months: number, branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    const tz = await this.tz(ctx.instituteId);
    const today = localYmd(tz);
    const [y, m] = today.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 - (months - 1), 1));
    const firstYmd = first.toISOString().slice(0, 10);
    const start = localDayRange(tz, firstYmd).start;
    const keys: string[] = [];
    for (let i = 0; i < months; i++) {
      const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + i, 1));
      keys.push(d.toISOString().slice(0, 7));
    }
    const inst = ctx.instituteId;

    const admissions = await this.prisma.$queryRaw<{ m: string; n: bigint }[]>`
      SELECT to_char(date_trunc('month', created_at AT TIME ZONE ${tz}), 'YYYY-MM') AS m, count(*) AS n
      FROM student_profiles
      WHERE institute_id = ${inst}::uuid AND created_at >= ${start} ${this.sqlIds('home_branch_id', ids)}
      GROUP BY 1`;
    const enrollments = await this.prisma.$queryRaw<{ m: string; n: bigint }[]>`
      SELECT to_char(date_trunc('month', created_at AT TIME ZONE ${tz}), 'YYYY-MM') AS m, count(*) AS n
      FROM student_enrollments
      WHERE institute_id = ${inst}::uuid AND created_at >= ${start} ${this.sqlIds('branch_id', ids)}
      GROUP BY 1`;
    let collection: { m: string; s: Prisma.Decimal | null }[] = [];
    if (ctx.permissions.has('reports.finance')) {
      collection = await this.prisma.$queryRaw<{ m: string; s: Prisma.Decimal | null }[]>`
        SELECT to_char(date_trunc('month', received_at AT TIME ZONE ${tz}), 'YYYY-MM') AS m, sum(amount) AS s
        FROM payments
        WHERE institute_id = ${inst}::uuid AND status = 'success' AND received_at >= ${start}
          ${this.sqlIds('branch_id', ids)}
        GROUP BY 1`;
    }
    const by = <T extends { m: string }>(rows: T[]) => new Map(rows.map((r) => [r.m, r]));
    const a = by(admissions);
    const e = by(enrollments);
    const c = by(collection);
    const canMoney = ctx.permissions.has('reports.finance');
    const att = ctx.permissions.has('attendance.read')
      ? await this.attendance.monthlyPct(
          ctx,
          keys.map((k) => ({ month: k })),
          branchId,
        )
      : null;
    return {
      months: keys.map((k, i) => ({
        attendancePct: att ? att[i].pct : null,
        month: k,
        admissions: Number(a.get(k)?.n ?? 0),
        enrollments: Number(e.get(k)?.n ?? 0),
        collection: canMoney ? fmt(money(c.get(k)?.s ?? 0)) : null,
      })),
    };
  }

  // -------------------------------------------------------- branch summary

  /** Branch-wise: students, trainers, admissions (range), collection (range, finance perm) */
  async branchSummary(ctx: AccessContext, from?: string, to?: string) {
    const ids = await this.branchIds(ctx);
    const tz = await this.tz(ctx.instituteId);
    const r = this.range(tz, from, to);
    const inst = ctx.instituteId;
    const branches = (await this.branchNames(inst)).filter((b) => !ids || ids.includes(b.id));
    const [students, active, admissions, trainers, collected, pending] = await Promise.all([
      this.prisma.studentProfile.groupBy({
        by: ['homeBranchId'],
        where: { instituteId: inst, deletedAt: null, homeBranchId: this.inIds(ids) },
        _count: true,
      }),
      this.prisma.studentEnrollment.groupBy({
        by: ['branchId'],
        where: { instituteId: inst, status: 'active', branchId: this.inIds(ids) },
        _count: true,
      }),
      this.prisma.studentProfile.groupBy({
        by: ['homeBranchId'],
        where: {
          instituteId: inst,
          homeBranchId: this.inIds(ids),
          createdAt: { gte: r.start, lt: r.end },
        },
        _count: true,
      }),
      this.prisma.userRole.groupBy({
        by: ['branchId'],
        where: {
          instituteId: inst,
          branchId: this.inIds(ids) ?? { not: null },
          role: { key: 'trainer' },
          user: { deletedAt: null },
        },
        _count: true,
      }),
      ctx.permissions.has('reports.finance')
        ? this.prisma.payment.groupBy({
            by: ['branchId'],
            where: {
              instituteId: inst,
              branchId: this.inIds(ids),
              status: 'success',
              receivedAt: { gte: r.start, lt: r.end },
            },
            _sum: { amount: true },
          })
        : Promise.resolve(null),
      ctx.permissions.has('reports.finance')
        ? this.prisma.studentFeeAccount.groupBy({
            by: ['branchId'],
            where: { instituteId: inst, branchId: this.inIds(ids), status: 'open' },
            _sum: { balanceAmount: true },
          })
        : Promise.resolve(null),
    ]);
    const cnt = <K extends string>(
      rows: ({ _count: number } & Record<K, string | null>)[],
      k: K,
      id: string,
    ) => rows.find((x) => x[k] === id)?._count ?? 0;
    return {
      from: r.from,
      to: r.to,
      branches: branches.map((b) => ({
        ...b,
        students: cnt(students, 'homeBranchId', b.id),
        activeEnrollments: cnt(active, 'branchId', b.id),
        admissions: cnt(admissions, 'homeBranchId', b.id),
        trainers: cnt(trainers, 'branchId', b.id),
        collected: collected
          ? fmt(sumOf(collected.find((x) => x.branchId === b.id)?._sum.amount))
          : null,
        pendingFees: pending
          ? fmt(sumOf(pending.find((x) => x.branchId === b.id)?._sum.balanceAmount))
          : null,
      })),
    };
  }

  // ----------------------------------------------------------------- finance

  async finance(ctx: AccessContext, from?: string, to?: string, branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    const tz = await this.tz(ctx.instituteId);
    const r = this.range(tz, from, to);
    const inst = ctx.instituteId;
    const payWhere: Prisma.PaymentWhereInput = {
      instituteId: inst,
      branchId: this.inIds(ids),
      status: 'success',
      receivedAt: { gte: r.start, lt: r.end },
    };
    const accWhere: Prisma.StudentFeeAccountWhereInput = {
      instituteId: inst,
      branchId: this.inIds(ids),
    };
    const t = new Date(localYmd(tz));
    const [total, byMode, byBranch, refunds, discounts, inst8, overdue, pending, voided] =
      await Promise.all([
        this.prisma.payment.aggregate({ where: payWhere, _sum: { amount: true }, _count: true }),
        this.prisma.payment.groupBy({
          by: ['mode'],
          where: payWhere,
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.payment.groupBy({
          by: ['branchId'],
          where: payWhere,
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.refund.groupBy({
          by: ['status'],
          where: {
            payment: { instituteId: inst, branchId: this.inIds(ids) },
            createdAt: { gte: r.start, lt: r.end },
          },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.discount.groupBy({
          by: ['status'],
          where: { feeAccount: accWhere, createdAt: { gte: r.start, lt: r.end } },
          _sum: { amount: true },
          _count: true,
        }),
        this.prisma.feeInstallment.groupBy({
          by: ['status'],
          where: { feeAccount: { ...accWhere, status: { in: ['open', 'settled'] } } },
          _sum: { amountDue: true, amountPaid: true },
          _count: true,
        }),
        this.prisma.feeInstallment.aggregate({
          where: {
            feeAccount: { ...accWhere, status: 'open' },
            status: { in: ['pending', 'partial', 'overdue'] },
            dueDate: { lt: t },
          },
          _sum: { amountDue: true, amountPaid: true },
          _count: true,
        }),
        this.prisma.studentFeeAccount.aggregate({
          where: { ...accWhere, status: 'open' },
          _sum: { balanceAmount: true },
          _count: true,
        }),
        this.prisma.payment.aggregate({
          where: { ...payWhere, status: 'voided' },
          _sum: { amount: true },
          _count: true,
        }),
      ]);
    const names = new Map((await this.branchNames(inst)).map((b) => [b.id, b]));
    const monthly = await this.prisma.$queryRaw<{ m: string; s: Prisma.Decimal; n: bigint }[]>`
      SELECT to_char(date_trunc('month', received_at AT TIME ZONE ${tz}), 'YYYY-MM') AS m,
             sum(amount) AS s, count(*) AS n
      FROM payments
      WHERE institute_id = ${inst}::uuid AND status = 'success'
        AND received_at >= ${r.start} AND received_at < ${r.end} ${this.sqlIds('branch_id', ids)}
      GROUP BY 1 ORDER BY 1`;
    const refundPaid = sumOf(refunds.find((x) => x.status === 'paid')?._sum.amount);
    return {
      from: r.from,
      to: r.to,
      collected: { amount: fmt(sumOf(total._sum.amount)), count: total._count },
      refundedPaid: fmt(refundPaid),
      netCollection: fmt(sumOf(total._sum.amount).sub(refundPaid)),
      voided: { amount: fmt(sumOf(voided._sum.amount)), count: voided._count },
      pendingFees: { amount: fmt(sumOf(pending._sum.balanceAmount)), accounts: pending._count },
      overdue: {
        amount: fmt(sumOf(overdue._sum.amountDue).sub(sumOf(overdue._sum.amountPaid))),
        installments: overdue._count,
      },
      byMode: byMode.map((x) => ({
        mode: x.mode,
        amount: fmt(sumOf(x._sum.amount)),
        count: x._count,
      })),
      byBranch: byBranch
        .map((x) => ({
          branch: names.get(x.branchId) ?? { id: x.branchId, code: '?', name: '?' },
          amount: fmt(sumOf(x._sum.amount)),
          count: x._count,
        }))
        .sort((a, b) => a.branch.code.localeCompare(b.branch.code)),
      monthly: monthly.map((x) => ({
        month: x.m,
        amount: fmt(money(x.s ?? 0)),
        count: Number(x.n),
      })),
      refunds: refunds.map((x) => ({
        status: x.status,
        amount: fmt(sumOf(x._sum.amount)),
        count: x._count,
      })),
      discounts: discounts.map((x) => ({
        status: x.status,
        amount: fmt(sumOf(x._sum.amount)),
        count: x._count,
      })),
      installments: inst8.map((x) => ({
        status: x.status,
        count: x._count,
        due: fmt(sumOf(x._sum.amountDue)),
        paid: fmt(sumOf(x._sum.amountPaid)),
      })),
    };
  }

  // ---------------------------------------------------------------- academic

  async academic(ctx: AccessContext, branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    const inst = ctx.instituteId;
    const batches = await this.prisma.batch.findMany({
      where: { instituteId: inst, deletedAt: null, branchId: this.inIds(ids) },
      select: {
        id: true,
        code: true,
        name: true,
        status: true,
        capacity: true,
        branch: { select: { id: true, code: true } },
        courses: { select: { course: { select: { id: true, code: true, title: true } } } },
        _count: { select: { enrollments: { where: { status: 'active' } } } },
      },
      orderBy: [{ status: 'asc' }, { code: 'asc' }],
      take: 500,
    });
    const courseMap = new Map<
      string,
      { id: string; code: string; title: string; batches: number; activeEnrollments: number }
    >();
    for (const b of batches) {
      for (const { course } of b.courses) {
        const c = courseMap.get(course.id) ?? { ...course, batches: 0, activeEnrollments: 0 };
        c.batches += 1;
        c.activeEnrollments += b._count.enrollments;
        courseMap.set(course.id, c);
      }
    }
    return {
      courses: [...courseMap.values()].sort((a, b) => b.activeEnrollments - a.activeEnrollments),
      batches: batches.map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        status: b.status,
        branch: b.branch,
        capacity: b.capacity,
        enrolled: b._count.enrollments,
        fillPct: b.capacity ? Math.round((b._count.enrollments / b.capacity) * 100) : null,
      })),
    };
  }
}
