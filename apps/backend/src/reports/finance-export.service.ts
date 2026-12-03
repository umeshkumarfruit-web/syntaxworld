import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope } from '../access/scope';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { localDayRange, localYmd } from '../fees/local-time';

type Ids = string[] | null;
type Dec = { toFixed(n: number): string } | null | undefined;

const n = (d: Dec) => (d == null ? 0 : Number(d.toFixed(2)));
const MONEY_FMT = '#,##0.00';
const ROW_LIMIT = 50_000;

/** Excel formula injection se bachav: = + - @ se shuru hone wala text */
const safe = (s: string | null | undefined) => {
  if (s == null) return '';
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

type Col = { header: string; key: string; width?: number; money?: boolean };

/**
 * Finance ki saari cheezein ek Excel file mein (har cheez alag sheet):
 * Summary, Payments, Student fees, EMIs, Expenses, Refunds, Discounts.
 * Branch Admin ko sirf apni branch; period institute timezone mein.
 */
@Injectable()
export class FinanceExportService {
  constructor(private readonly prisma: PrismaService) {}

  async build(ctx: AccessContext, from?: string, to?: string, branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId: ctx.instituteId },
      select: { timezone: true },
    });
    const tz = s?.timezone ?? 'Asia/Kolkata';
    const today = localYmd(tz);
    const f = from ?? `${today.slice(0, 8)}01`;
    const t = to ?? today;
    if (f > t) throw ApiError.unprocessable('INVALID_RANGE', '"from" must be on or before "to"');
    const start = localDayRange(tz, f).start;
    const end = localDayRange(tz, t).end;
    const inst = ctx.instituteId;
    const br = ids ? { in: ids } : undefined;
    const day = (d: Date | null | undefined) =>
      d ? new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d) : '';
    const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : '');
    const staff = { select: { email: true, staffProfile: { select: { fullName: true } } } };
    const who = (u: { email: string | null; staffProfile: { fullName: string } | null } | null) =>
      u ? (u.staffProfile?.fullName ?? u.email ?? '') : '';
    const studentSel = {
      select: { studentCode: true, fullName: true, user: { select: { phone: true } } },
    };

    const [branches, payments, accounts, expenses, refunds, discounts] = await Promise.all([
      this.prisma.branch.findMany({
        where: { instituteId: inst, ...(ids ? { id: { in: ids } } : {}) },
        select: { id: true, code: true, name: true },
      }),
      this.prisma.payment.findMany({
        where: { instituteId: inst, branchId: br, receivedAt: { gte: start, lt: end } },
        select: {
          receivedAt: true,
          amount: true,
          mode: true,
          status: true,
          upiReference: true,
          note: true,
          voidReason: true,
          branchId: true,
          receipt: { select: { receiptNo: true } },
          student: studentSel,
          feeAccount: {
            select: { enrollment: { select: { batch: { select: { code: true, name: true } } } } },
          },
          collectedBy: staff,
        },
        orderBy: { receivedAt: 'asc' },
        take: ROW_LIMIT,
      }),
      this.prisma.studentFeeAccount.findMany({
        where: { instituteId: inst, branchId: br },
        select: {
          branchId: true,
          grossAmount: true,
          discountAmount: true,
          netAmount: true,
          paidAmount: true,
          balanceAmount: true,
          status: true,
          createdAt: true,
          feePlan: { select: { name: true, course: { select: { title: true } } } },
          enrollment: {
            select: {
              enrolledOn: true,
              batch: { select: { code: true, name: true } },
              student: studentSel,
            },
          },
          installments: {
            select: { seq: true, dueDate: true, amountDue: true, amountPaid: true, status: true },
            orderBy: { seq: 'asc' },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: ROW_LIMIT,
      }),
      this.prisma.expense.findMany({
        where: {
          instituteId: inst,
          branchId: br,
          deletedAt: null,
          spentOn: { gte: new Date(f), lte: new Date(t) },
        },
        select: {
          spentOn: true,
          branchId: true,
          category: true,
          amount: true,
          description: true,
          recordedBy: staff,
        },
        orderBy: { spentOn: 'asc' },
        take: ROW_LIMIT,
      }),
      this.prisma.refund.findMany({
        where: { payment: { instituteId: inst, branchId: br }, createdAt: { gte: start, lt: end } },
        select: {
          createdAt: true,
          paidAt: true,
          amount: true,
          status: true,
          reason: true,
          requestedBy: staff,
          approvedBy: staff,
          payment: {
            select: {
              branchId: true,
              receipt: { select: { receiptNo: true } },
              student: studentSel,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: ROW_LIMIT,
      }),
      this.prisma.discount.findMany({
        where: {
          feeAccount: { instituteId: inst, branchId: br },
          createdAt: { gte: start, lt: end },
        },
        select: {
          createdAt: true,
          kind: true,
          value: true,
          amount: true,
          status: true,
          reason: true,
          appliedBy: staff,
          approvedBy: staff,
          feeAccount: {
            select: { branchId: true, enrollment: { select: { student: studentSel } } },
          },
        },
        orderBy: { createdAt: 'asc' },
        take: ROW_LIMIT,
      }),
    ]);
    const bName = new Map(branches.map((b) => [b.id, `${b.code} · ${b.name}`]));
    const branchOf = (id: string) => bName.get(id) ?? '';
    const todayDate = new Date(today);
    const instStatus = (i: { status: string; dueDate: Date; amountPaid: Dec }) => {
      if (i.status === 'paid' || i.status === 'waived') return i.status;
      if (i.dueDate < todayDate) return 'overdue';
      return n(i.amountPaid) > 0 ? 'partial' : 'pending';
    };

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Admin panel';
    wb.created = new Date();
    const sheet = (name: string, cols: Col[], rows: Record<string, unknown>[]) => {
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16 }));
      for (const r of rows) ws.addRow(r);
      ws.getRow(1).font = { bold: true };
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EAF6' } };
      cols.forEach((c, i) => {
        if (c.money) ws.getColumn(i + 1).numFmt = MONEY_FMT;
      });
      if (rows.length)
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
      return ws;
    };

    // ---------------------------------------------------------------- Payments
    const payRows = payments.map((p) => ({
      date: day(p.receivedAt),
      receipt: p.receipt?.receiptNo ?? '',
      code: p.student.studentCode,
      name: safe(p.student.fullName),
      phone: p.student.user?.phone ?? '',
      branch: branchOf(p.branchId),
      batch: p.feeAccount.enrollment.batch
        ? `${p.feeAccount.enrollment.batch.code} · ${p.feeAccount.enrollment.batch.name}`
        : '',
      mode: p.mode,
      amount: n(p.amount),
      status: p.status,
      upi: safe(p.upiReference),
      by: safe(who(p.collectedBy)),
      note: safe(p.note ?? p.voidReason),
    }));

    // ------------------------------------------------------- Student fees + EMIs
    const accRows: Record<string, unknown>[] = [];
    const emiRows: Record<string, unknown>[] = [];
    let overdueAmount = 0;
    for (const a of accounts) {
      const st = a.enrollment.student;
      const batch = a.enrollment.batch
        ? `${a.enrollment.batch.code} · ${a.enrollment.batch.name}`
        : '';
      const open = a.installments.filter((i) => !['paid', 'waived'].includes(i.status));
      const overdue = open.filter((i) => instStatus(i) === 'overdue');
      const overdueAmt = overdue.reduce((s2, i) => s2 + n(i.amountDue) - n(i.amountPaid), 0);
      if (a.status === 'open') overdueAmount += overdueAmt;
      const next = open[0];
      accRows.push({
        code: st.studentCode,
        name: safe(st.fullName),
        phone: st.user?.phone ?? '',
        branch: branchOf(a.branchId),
        batch,
        course: safe(a.feePlan?.course.title),
        plan: safe(a.feePlan?.name),
        enrolled: ymd(a.enrollment.enrolledOn),
        gross: n(a.grossAmount),
        discount: n(a.discountAmount),
        net: n(a.netAmount),
        paid: n(a.paidAmount),
        balance: n(a.balanceAmount),
        overdueEmis: overdue.length,
        overdueAmt: Math.round(overdueAmt * 100) / 100,
        nextDue: next ? ymd(next.dueDate) : '',
        nextAmt: next ? Math.round((n(next.amountDue) - n(next.amountPaid)) * 100) / 100 : '',
        status: a.status,
      });
      for (const i of a.installments) {
        emiRows.push({
          code: st.studentCode,
          name: safe(st.fullName),
          phone: st.user?.phone ?? '',
          branch: branchOf(a.branchId),
          batch,
          plan: safe(a.feePlan?.name),
          seq: i.seq,
          due: ymd(i.dueDate),
          amount: n(i.amountDue),
          paid: n(i.amountPaid),
          remaining: Math.round((n(i.amountDue) - n(i.amountPaid)) * 100) / 100,
          status: instStatus(i),
        });
      }
    }

    const expRows = expenses.map((e) => ({
      date: ymd(e.spentOn),
      branch: branchOf(e.branchId),
      category: e.category,
      amount: n(e.amount),
      description: safe(e.description),
      by: safe(who(e.recordedBy)),
    }));
    const refRows = refunds.map((r) => ({
      date: day(r.createdAt),
      receipt: r.payment.receipt?.receiptNo ?? '',
      code: r.payment.student.studentCode,
      name: safe(r.payment.student.fullName),
      branch: branchOf(r.payment.branchId),
      amount: n(r.amount),
      status: r.status,
      paidOn: day(r.paidAt),
      reason: safe(r.reason),
      requestedBy: safe(who(r.requestedBy)),
      approvedBy: safe(who(r.approvedBy)),
    }));
    const discRows = discounts.map((d) => ({
      date: day(d.createdAt),
      code: d.feeAccount.enrollment.student.studentCode,
      name: safe(d.feeAccount.enrollment.student.fullName),
      branch: branchOf(d.feeAccount.branchId),
      kind: d.kind,
      value: n(d.value),
      amount: n(d.amount),
      status: d.status,
      reason: safe(d.reason),
      appliedBy: safe(who(d.appliedBy)),
      approvedBy: safe(who(d.approvedBy)),
    }));

    // ---------------------------------------------------------------- Summary
    const ok = payments.filter((p) => p.status === 'success');
    const sumBy = (mode: string) =>
      ok.filter((p) => p.mode === mode).reduce((s2, p) => s2 + n(p.amount), 0);
    const collected = ok.reduce((s2, p) => s2 + n(p.amount), 0);
    const refundsPaid = refunds
      .filter((r) => r.status === 'paid')
      .reduce((s2, r) => s2 + n(r.amount), 0);
    const expenseTotal = expenses.reduce((s2, e) => s2 + n(e.amount), 0);
    const pending = accounts
      .filter((a) => a.status === 'open')
      .reduce((s2, a) => s2 + n(a.balanceAmount), 0);
    const r2 = (x: number) => Math.round(x * 100) / 100;
    const summary = wb.addWorksheet('Summary');
    summary.columns = [
      { header: 'Item', key: 'k', width: 34 },
      { header: 'Value', key: 'v', width: 22 },
    ];
    const lines: [string, string | number, boolean?][] = [
      ['Period', `${f} to ${t}`],
      [
        'Branch',
        branchId ? branchOf(branchId) : ids ? ids.map(branchOf).join(', ') : 'All branches',
      ],
      ['Generated on', day(new Date())],
      ['Fees collected (period)', r2(collected), true],
      ['  Cash', r2(sumBy('cash')), true],
      ['  UPI', r2(sumBy('upi')), true],
      ['  Online', r2(collected - sumBy('cash') - sumBy('upi')), true],
      ['Payments (count)', ok.length],
      ['Refunds paid (period)', r2(refundsPaid), true],
      ['Expenses (period)', r2(expenseTotal), true],
      ['Net (collected - refunds - expenses)', r2(collected - refundsPaid - expenseTotal), true],
      ['Pending fees (all open accounts, today)', r2(pending), true],
      ['Overdue fees (today)', r2(overdueAmount), true],
      [
        'Students with pending fees',
        accounts.filter((a) => a.status === 'open' && n(a.balanceAmount) > 0).length,
      ],
    ];
    for (const [k, v, m] of lines) {
      const row = summary.addRow({ k, v });
      if (m) row.getCell(2).numFmt = MONEY_FMT;
    }
    summary.getRow(1).font = { bold: true };

    sheet(
      'Payments',
      [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Receipt no', key: 'receipt', width: 22 },
        { header: 'Student ID', key: 'code', width: 14 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Phone', key: 'phone', width: 15 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Batch', key: 'batch', width: 22 },
        { header: 'Mode', key: 'mode', width: 9 },
        { header: 'Amount', key: 'amount', width: 13, money: true },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'UPI ref', key: 'upi', width: 16 },
        { header: 'Collected by', key: 'by', width: 20 },
        { header: 'Note', key: 'note', width: 30 },
      ],
      payRows,
    );
    sheet(
      'Student fees',
      [
        { header: 'Student ID', key: 'code', width: 14 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Phone', key: 'phone', width: 15 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Batch', key: 'batch', width: 22 },
        { header: 'Course', key: 'course', width: 22 },
        { header: 'Fee plan', key: 'plan', width: 14 },
        { header: 'Enrolled on', key: 'enrolled', width: 12 },
        { header: 'Total fee', key: 'gross', width: 13, money: true },
        { header: 'Discount', key: 'discount', width: 12, money: true },
        { header: 'Net fee', key: 'net', width: 13, money: true },
        { header: 'Paid', key: 'paid', width: 13, money: true },
        { header: 'Pending', key: 'balance', width: 13, money: true },
        { header: 'Overdue EMIs', key: 'overdueEmis', width: 12 },
        { header: 'Overdue amount', key: 'overdueAmt', width: 14, money: true },
        { header: 'Next due date', key: 'nextDue', width: 13 },
        { header: 'Next due amount', key: 'nextAmt', width: 14, money: true },
        { header: 'Account status', key: 'status', width: 13 },
      ],
      accRows,
    );
    sheet(
      'EMIs',
      [
        { header: 'Student ID', key: 'code', width: 14 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Phone', key: 'phone', width: 15 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Batch', key: 'batch', width: 22 },
        { header: 'Fee plan', key: 'plan', width: 14 },
        { header: 'EMI #', key: 'seq', width: 7 },
        { header: 'Due date', key: 'due', width: 12 },
        { header: 'EMI amount', key: 'amount', width: 13, money: true },
        { header: 'Paid', key: 'paid', width: 13, money: true },
        { header: 'Remaining', key: 'remaining', width: 13, money: true },
        { header: 'Status', key: 'status', width: 10 },
      ],
      emiRows,
    );
    sheet(
      'Expenses',
      [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Category', key: 'category', width: 14 },
        { header: 'Amount', key: 'amount', width: 13, money: true },
        { header: 'Description', key: 'description', width: 34 },
        { header: 'Recorded by', key: 'by', width: 20 },
      ],
      expRows,
    );
    sheet(
      'Refunds',
      [
        { header: 'Requested on', key: 'date', width: 13 },
        { header: 'Receipt no', key: 'receipt', width: 22 },
        { header: 'Student ID', key: 'code', width: 14 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Amount', key: 'amount', width: 13, money: true },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'Paid on', key: 'paidOn', width: 12 },
        { header: 'Reason', key: 'reason', width: 30 },
        { header: 'Requested by', key: 'requestedBy', width: 20 },
        { header: 'Approved by', key: 'approvedBy', width: 20 },
      ],
      refRows,
    );
    sheet(
      'Discounts',
      [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Student ID', key: 'code', width: 14 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Branch', key: 'branch', width: 22 },
        { header: 'Type', key: 'kind', width: 9 },
        { header: 'Value', key: 'value', width: 10 },
        { header: 'Amount', key: 'amount', width: 13, money: true },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'Reason', key: 'reason', width: 30 },
        { header: 'Applied by', key: 'appliedBy', width: 20 },
        { header: 'Approved by', key: 'approvedBy', width: 20 },
      ],
      discRows,
    );

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer: buf, fileName: `finance-${f}-to-${t}.xlsx` };
  }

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
}
