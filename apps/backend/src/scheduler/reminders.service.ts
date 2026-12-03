import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service';
import { advanceBatchStatuses } from '../batches/batch-status';
import { localYmd } from '../fees/local-time';
import { addDays, parseYmd, ymd } from '../fees/money';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { HolidaysAnnouncementsService } from '../operations/holidays-announcements.service';
import { JOBS, JobRunner } from './job-runner.service';

const UNPAID = ['pending', 'partial', 'overdue'] as const;
/** Overdue reminder in dino par (roz nahi - spam nahi) */
export const OVERDUE_REMIND_DAYS = [1, 7, 14, 30] as const;
const DUE_SOON_DAYS = 3;
const WINDOW_MIN = 60;

const money = (v: Prisma.Decimal) => v.toFixed(2);
const prettyDate = (d: Date) =>
  new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
const prettyTime = (tz: string, d: Date) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(d);

/**
 * Phase 10 scheduled jobs. Har job `now` leta hai (tests clock freeze kar sakein).
 * Saare reminders `dedupeKey` ke saath -> job dobara chale to bhi ek hi baar jaata hai.
 */
@Injectable()
export class RemindersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runner: JobRunner,
    private readonly notify: NotificationsService,
    private readonly announcements: HolidaysAnnouncementsService,
  ) {}

  // ------------------------------------------------------------------ cron entry points

  @Cron(CronExpression.EVERY_MINUTE, { name: JOBS.announcements })
  async cronAnnouncements() {
    await this.runner.tick(JOBS.announcements, () => this.announcements.publishDue());
  }

  @Cron('0 9 * * *', { name: JOBS.fees, timeZone: 'Asia/Kolkata' })
  async cronFees() {
    await this.runner.tick(JOBS.fees, () => this.feeReminders());
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { name: JOBS.classes })
  async cronClasses() {
    await this.runner.tick(JOBS.classes, () => this.classReminders());
  }

  /** Batch status dates ke hisaab se: upcoming -> running -> completed (har ghante) */
  @Cron(CronExpression.EVERY_HOUR, { name: JOBS.batchStatus })
  async cronBatchStatus() {
    await this.runner.tick(JOBS.batchStatus, () => advanceBatchStatuses(this.prisma));
  }

  // ------------------------------------------------------------------ fees (roz 09:00 IST)

  /**
   * Student: 3 din pehle, due ke din, aur overdue hone ke 1/7/14/30 din baad.
   * Branch Admin: apni branch ka overdue summary (roz ek).
   * Sirf open fee account + active enrollment.
   */
  async feeReminders(now = new Date()): Promise<number> {
    const settings = await this.prisma.instituteSettings.findMany({
      select: { instituteId: true, timezone: true },
    });
    let sent = 0;
    for (const s of settings) {
      const today = localYmd(s.timezone, now);
      const t0 = parseYmd(today);
      const soon = addDays(t0, DUE_SOON_DAYS);
      const overdueDates = OVERDUE_REMIND_DAYS.map((d) => addDays(t0, -d));

      const rows = await this.prisma.feeInstallment.findMany({
        where: {
          status: { in: [...UNPAID] },
          dueDate: { in: [soon, t0, ...overdueDates] },
          feeAccount: {
            instituteId: s.instituteId,
            status: 'open',
            enrollment: { status: 'active' },
          },
        },
        select: {
          id: true,
          dueDate: true,
          amountDue: true,
          amountPaid: true,
          feeAccount: {
            select: {
              id: true,
              branchId: true,
              enrollment: { select: { studentId: true, batch: { select: { name: true } } } },
            },
          },
        },
      });
      for (const i of rows) {
        const left = i.amountDue.sub(i.amountPaid);
        if (left.lte(0)) continue;
        const due = ymd(i.dueDate);
        const days = Math.round((t0.getTime() - i.dueDate.getTime()) / 86_400_000);
        const acc = i.feeAccount;
        const base = {
          instituteId: s.instituteId,
          branchId: acc.branchId,
          to: { userIds: [acc.enrollment.studentId] },
          data: { route: '/fees', feeAccountId: acc.id, installmentId: i.id },
        };
        const amount = money(left);
        const batch = acc.enrollment.batch.name;
        sent += await this.prisma.$transaction((tx) =>
          days < 0
            ? this.notify.send(tx, {
                ...base,
                template: 'fee.due_soon',
                vars: { amount, batch, date: prettyDate(i.dueDate) },
                dedupeKey: `fee.due_soon:${i.id}:${due}`,
              })
            : days === 0
              ? this.notify.send(tx, {
                  ...base,
                  template: 'fee.due_today',
                  vars: { amount, batch },
                  dedupeKey: `fee.due_today:${i.id}:${due}`,
                })
              : this.notify.send(tx, {
                  ...base,
                  template: 'fee.overdue',
                  vars: { amount, batch, date: prettyDate(i.dueDate) },
                  dedupeKey: `fee.overdue:${i.id}:${due}:${days}`,
                }),
        );
      }

      // Branch Admin: overdue summary
      const pending = await this.prisma.$queryRaw<
        { branch_id: string; n: number; amount: Prisma.Decimal }[]
      >`
        SELECT a.branch_id, count(*)::int AS n, sum(i.amount_due - i.amount_paid) AS amount
        FROM fee_installments i
        JOIN student_fee_accounts a ON a.id = i.fee_account_id
        JOIN student_enrollments e ON e.id = a.enrollment_id
        WHERE a.institute_id = ${s.instituteId}::uuid
          AND a.status = 'open' AND e.status = 'active'
          AND i.status IN ('pending', 'partial', 'overdue')
          AND i.due_date < ${t0}::date
          AND i.amount_due > i.amount_paid
        GROUP BY a.branch_id`;
      if (!pending.length) continue;
      const branches = await this.prisma.branch.findMany({
        where: { instituteId: s.instituteId, id: { in: pending.map((p) => p.branch_id) } },
        select: { id: true, name: true },
      });
      const names = new Map(branches.map((b) => [b.id, b.name]));
      for (const p of pending) {
        sent += await this.prisma.$transaction((tx) =>
          this.notify.send(tx, {
            template: 'fee.pending_alert',
            vars: {
              count: String(p.n),
              amount: money(new Prisma.Decimal(p.amount)),
              branch: names.get(p.branch_id) ?? 'your branch',
            },
            instituteId: s.instituteId,
            branchId: p.branch_id,
            to: { roles: ['branch_admin'] },
            data: { route: '/fees' },
            dedupeKey: `fee.pending_alert:${p.branch_id}:${today}`,
          }),
        );
      }
    }
    return sent;
  }

  // ------------------------------------------------------------------ classes + tests (har 5 min)

  /** Agle 60 minute mein shuru hone wali class (students + trainer) aur test (students) */
  async classReminders(now = new Date()): Promise<number> {
    const until = new Date(now.getTime() + WINDOW_MIN * 60_000);
    const tzs = new Map(
      (
        await this.prisma.instituteSettings.findMany({
          select: { instituteId: true, timezone: true },
        })
      ).map((s) => [s.instituteId, s.timezone]),
    );
    const tz = (id: string) => tzs.get(id) ?? 'Asia/Kolkata';
    let sent = 0;

    const lectures = await this.prisma.lecture.findMany({
      where: {
        scheduledAt: { gt: now, lte: until },
        batch: { deletedAt: null, status: { in: ['upcoming', 'running'] } },
      },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        trainerId: true,
        batch: { select: { id: true, instituteId: true, branchId: true } },
      },
    });
    for (const l of lectures) {
      const students = await this.prisma.studentEnrollment.findMany({
        where: { batchId: l.batch.id, status: 'active' },
        select: { studentId: true },
      });
      sent += await this.prisma.$transaction((tx) =>
        this.notify.send(tx, {
          template: 'class.upcoming',
          vars: { title: l.title, time: prettyTime(tz(l.batch.instituteId), l.scheduledAt) },
          instituteId: l.batch.instituteId,
          branchId: l.batch.branchId,
          to: { userIds: [...students.map((s) => s.studentId), l.trainerId] },
          data: { kind: 'lecture', lectureId: l.id, batchId: l.batch.id },
          dedupeKey: `class.upcoming:${l.id}:${l.scheduledAt.toISOString()}`,
        }),
      );
    }

    const tests = await this.prisma.assessment.findMany({
      where: { status: 'published', deletedAt: null, opensAt: { gt: now, lte: until } },
      select: {
        id: true,
        kind: true,
        title: true,
        opensAt: true,
        instituteId: true,
        courseId: true,
        batchId: true,
        batch: { select: { branchId: true } },
      },
    });
    for (const a of tests) {
      const students = await this.prisma.studentEnrollment.findMany({
        where: {
          instituteId: a.instituteId,
          status: 'active',
          ...(a.batchId
            ? { batchId: a.batchId }
            : { batch: { deletedAt: null, courses: { some: { courseId: a.courseId } } } }),
        },
        select: { studentId: true },
      });
      sent += await this.prisma.$transaction((tx) =>
        this.notify.send(tx, {
          template: 'test.starting',
          vars: { title: a.title, time: prettyTime(tz(a.instituteId), a.opensAt!) },
          instituteId: a.instituteId,
          branchId: a.batch?.branchId ?? null,
          to: { userIds: students.map((s) => s.studentId) },
          data: { kind: a.kind, assessmentId: a.id, courseId: a.courseId },
          dedupeKey: `test.starting:${a.id}:${a.opensAt!.toISOString()}`,
        }),
      );
    }
    return sent;
  }
}
