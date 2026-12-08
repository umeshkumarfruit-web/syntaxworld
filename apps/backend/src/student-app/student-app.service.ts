import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import type { AccessContext } from '../access/access-context';
import { branchIdsWhere, inScope } from '../access/scope';
import { AttendanceService } from '../attendance/attendance.service';
import { eachDay, isClassDay } from '../attendance/class-days';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { EnrollmentsService } from '../enrollments/enrollments.service';
import { localYmd } from '../fees/local-time';
import { parseYmd } from '../fees/money';
import { Prisma } from '../generated/prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import type {
  ApproveAdmissionDto,
  CreateAdmissionRequestDto,
  CreateCorrectionRequestDto,
  DecisionNoteDto,
  MyAttendanceQueryDto,
  RejectDto,
  RequestListQueryDto,
} from './student-app.dto';

type Status = 'present' | 'absent' | 'late' | 'excused';
type Counts = Record<Status, number>;
const zero = (): Counts => ({ present: 0, absent: 0, late: 0, excused: 0 });
const withPct = (c: Counts) => {
  const total = c.present + c.absent + c.late + c.excused;
  const attended = c.present + c.late;
  return { ...c, total, pct: total ? Math.round((attended * 1000) / total) / 10 : null };
};
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const hmOf = (d: Date) => d.toISOString().slice(11, 16);
/** Correction requests allowed only for recent records */
const CORRECTION_WINDOW_DAYS = 30;

const ADMISSION_SELECT = {
  id: true,
  status: true,
  note: true,
  decisionNote: true,
  decidedAt: true,
  enrollmentId: true,
  createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  course: { select: { id: true, code: true, title: true } },
  batch: { select: { id: true, code: true, name: true } },
  student: { select: { userId: true, studentCode: true, fullName: true, photoFileId: true } },
} satisfies Prisma.AdmissionRequestSelect;

const CORRECTION_SELECT = {
  id: true,
  status: true,
  currentStatus: true,
  requestedStatus: true,
  reason: true,
  decisionNote: true,
  decidedAt: true,
  createdAt: true,
  branch: { select: { id: true, code: true, name: true } },
  session: {
    select: {
      id: true,
      sessionDate: true,
      startsAt: true,
      batch: { select: { id: true, code: true, name: true } },
    },
  },
  student: { select: { userId: true, studentCode: true, fullName: true, photoFileId: true } },
} satisfies Prisma.AttendanceCorrectionRequestSelect;

type CorrectionRow = Prisma.AttendanceCorrectionRequestGetPayload<{
  select: typeof CORRECTION_SELECT;
}>;
const correctionView = ({ session, ...r }: CorrectionRow) => ({
  ...r,
  session: {
    id: session.id,
    date: ymd(session.sessionDate),
    startsAt: hmOf(session.startsAt),
    batch: session.batch,
  },
});

/**
 * Student app APIs. The student is ALWAYS the authenticated user (ctx.userId); ids of other
 * students are never accepted from the client. Admin side is branch-scoped.
 */
@Injectable()
export class StudentAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly enrollments: EnrollmentsService,
    private readonly attendance: AttendanceService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ------------------------------------------------------------------ public
  /** Branch list for the registration form: names only (no phone/address/location) */
  async publicBranches(instituteSlug: string) {
    const inst = await this.prisma.institute.findFirst({
      where: { slug: instituteSlug, status: 'active', deletedAt: null },
      select: { id: true, name: true },
    });
    if (!inst) throw ApiError.notFound('Institute not found');
    const branches = await this.prisma.branch.findMany({
      where: { instituteId: inst.id, isActive: true, deletedAt: null },
      select: { id: true, code: true, name: true },
      orderBy: { name: 'asc' },
    });
    return { institute: { name: inst.name }, branches };
  }

  // ------------------------------------------------------------------ student
  private async me(ctx: AccessContext) {
    const s = await this.prisma.studentProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true, homeBranchId: true, fullName: true, studentCode: true },
    });
    if (!s) throw ApiError.notFound('Student profile not found (admission pending)');
    return s;
  }

  private async tz(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: { timezone: true },
    });
    return s?.timezone ?? 'Asia/Kolkata';
  }

  /** Own attendance: overall + selected period (calendar) + batch-wise */
  async myAttendance(ctx: AccessContext, q: MyAttendanceQueryDto) {
    const me = await this.me(ctx);
    const today = localYmd(await this.tz(ctx.instituteId));
    const from = q.from ?? `${today.slice(0, 7)}-01`;
    const to = q.to ?? today;
    if (from > to) throw ApiError.unprocessable('INVALID_RANGE', '"from" must be before "to"');

    const rows = await this.prisma.studentAttendance.findMany({
      where: { studentId: me.userId, session: { instituteId: ctx.instituteId } },
      select: {
        status: true,
        session: {
          select: {
            id: true,
            sessionDate: true,
            startsAt: true,
            batch: { select: { id: true, code: true, name: true } },
          },
        },
      },
      orderBy: [{ session: { sessionDate: 'desc' } }, { session: { startsAt: 'desc' } }],
    });
    const overall = zero();
    const period = zero();
    const byBatch = new Map<
      string,
      { batch: (typeof rows)[number]['session']['batch']; c: Counts }
    >();
    const records: {
      sessionId: string;
      date: string;
      startsAt: string;
      batch: (typeof rows)[number]['session']['batch'];
      status: Status;
    }[] = [];
    for (const r of rows) {
      overall[r.status]++;
      const e = byBatch.get(r.session.batch.id) ?? { batch: r.session.batch, c: zero() };
      e.c[r.status]++;
      byBatch.set(r.session.batch.id, e);
      const d = ymd(r.session.sessionDate);
      if (d >= from && d <= to) {
        period[r.status]++;
        records.push({
          sessionId: r.session.id,
          date: d,
          startsAt: hmOf(r.session.startsAt),
          batch: r.session.batch,
          status: r.status,
        });
      }
    }
    const pending = await this.prisma.attendanceCorrectionRequest.findMany({
      where: {
        studentId: me.userId,
        status: 'pending',
        sessionId: { in: records.map((r) => r.sessionId) },
      },
      select: { sessionId: true, requestedStatus: true },
    });
    const pendingBy = new Map(pending.map((p) => [p.sessionId, p.requestedStatus]));
    const calendar = await this.classCalendar(ctx, me.userId, from, to < today ? to : today);
    return {
      calendar,
      overall: withPct(overall),
      period: { from, to, ...withPct(period) },
      byBatch: [...byBatch.values()].map((e) => ({ batch: e.batch, ...withPct(e.c) })),
      records: records.map((r) => ({
        ...r,
        pendingCorrection: pendingBy.get(r.sessionId) ?? null,
      })),
      correctionWindowDays: CORRECTION_WINDOW_DAYS,
    };
  }

  /**
   * Calendar ke liye: kis din timetable mein class thi (batch ke din + dates), aur kis din holiday.
   * Jis din class nahi, wahan attendance nahi lagti (na absent ginta).
   */
  private async classCalendar(ctx: AccessContext, studentId: string, from: string, to: string) {
    if (from > to) return [];
    const [enr, holidays] = await Promise.all([
      this.prisma.studentEnrollment.findMany({
        where: {
          studentId,
          status: { in: ['active', 'completed'] },
          batch: { instituteId: ctx.instituteId, deletedAt: null },
        },
        select: {
          batch: {
            select: { code: true, branchId: true, schedule: true, startDate: true, endDate: true },
          },
        },
      }),
      this.prisma.holiday.findMany({
        where: {
          instituteId: ctx.instituteId,
          holidayDate: { gte: parseYmd(from), lte: parseYmd(to) },
        },
        select: { branchId: true, holidayDate: true, title: true },
      }),
    ]);
    const batches = enr.map((e) => e.batch);
    return eachDay(from, to)
      .map((date) => {
        const on = batches.filter((b) => isClassDay(b, date));
        if (!on.length) return null;
        const holiday =
          holidays.find(
            (h) =>
              ymd(h.holidayDate) === date &&
              (h.branchId === null || on.some((b) => b.branchId === h.branchId)),
          )?.title ?? null;
        return { date, batches: on.map((b) => b.code), holiday };
      })
      .filter((d) => d !== null);
  }

  /** Contacts for the Help screen: own branch + institute (from DB, never invented) */
  async mySupport(ctx: AccessContext) {
    const me = await this.me(ctx);
    const [inst, branch] = await Promise.all([
      this.prisma.institute.findUnique({ where: { id: ctx.instituteId }, select: { name: true } }),
      this.prisma.branch.findFirst({
        where: { id: me.homeBranchId, instituteId: ctx.instituteId },
        select: { code: true, name: true, address: true, phone: true },
      }),
    ]);
    return { institute: { name: inst?.name ?? null }, branch };
  }

  /** Batches a student can request for a course: own home branch, upcoming/running */
  async courseBatches(ctx: AccessContext, courseId: string) {
    const me = await this.me(ctx);
    const course = await this.prisma.course.findFirst({
      where: {
        id: courseId,
        instituteId: ctx.instituteId,
        deletedAt: null,
        status: 'published',
        OR: [{ branchId: null }, { branchId: me.homeBranchId }],
      },
      select: { id: true, code: true, title: true },
    });
    if (!course) throw ApiError.notFound('Course not found');
    const [batches, feePlans] = await Promise.all([
      this.prisma.batch.findMany({
        where: {
          instituteId: ctx.instituteId,
          branchId: me.homeBranchId,
          deletedAt: null,
          status: { in: ['upcoming', 'running'] },
          courses: { some: { courseId } },
        },
        select: {
          id: true,
          code: true,
          name: true,
          startDate: true,
          endDate: true,
          schedule: true,
          status: true,
          capacity: true,
          branch: { select: { code: true, name: true } },
          _count: { select: { enrollments: { where: { status: 'active' } } } },
          branchId: true,
          onlineAdmission: true,
          onlineFeePlan: { select: { name: true, totalAmount: true, isActive: true } },
          enrollments: {
            where: { studentId: ctx.userId, status: 'active' },
            select: { id: true },
            take: 1,
          },
        },
        orderBy: { startDate: 'asc' },
      }),
      this.prisma.feePlan.findMany({
        where: { instituteId: ctx.instituteId, courseId, isActive: true },
        select: {
          id: true,
          name: true,
          totalAmount: true,
          installmentCount: true,
          installments: { orderBy: { seq: 'asc' }, take: 1, select: { amount: true } },
        },
        orderBy: { totalAmount: 'asc' },
      }),
    ]);
    // Phase 9: kis branch par online payment chalu hai (Buy button ke liye)
    const live = this.config.get('PAYMENTS_LIVE_ENABLED', { infer: true });
    const payReady = new Set(
      (
        await this.prisma.paymentGatewayAccount.findMany({
          where: {
            instituteId: ctx.instituteId,
            branchId: { in: [...new Set(batches.map((b) => b.branchId))] },
            status: 'active',
            env: { in: live ? ['test', 'live'] : ['test'] },
          },
          select: { branchId: true },
        })
      ).map((g) => g.branchId),
    );
    return {
      course,
      batches: batches.map(
        ({ _count, branchId, onlineAdmission, onlineFeePlan, enrollments, ...b }) => {
          const seatsLeft =
            b.capacity === null ? null : Math.max(0, b.capacity - _count.enrollments);
          const enrolled = enrollments.length > 0;
          // Har open batch app se kharida ja sakta hai: batch ka online plan, warna course ka
          // sabse sasta active plan. Student full ya EMI khud chunta hai.
          const def =
            onlineAdmission && onlineFeePlan?.isActive
              ? { totalAmount: onlineFeePlan.totalAmount, name: onlineFeePlan.name }
              : feePlans[0];
          return {
            ...b,
            startDate: ymd(b.startDate),
            endDate: b.endDate ? ymd(b.endDate) : null,
            seatsLeft,
            enrolled,
            // Online admission: full ya pehli EMI bharo -> turant batch mein
            onlineAdmission: def
              ? {
                  price: def.totalAmount.toFixed(2),
                  feePlanName: def.name,
                  available: payReady.has(branchId) && !enrolled && seatsLeft !== 0,
                }
              : null,
          };
        },
      ),
      feePlans: feePlans.map(({ installments, ...p }) => ({
        ...p,
        totalAmount: p.totalAmount.toFixed(2),
        // Online admission with EMI: this much now, the rest from Fees
        firstInstallment: installments[0]?.amount.toFixed(2) ?? p.totalAmount.toFixed(2),
      })),
    };
  }

  async myAdmissionRequests(ctx: AccessContext) {
    const me = await this.me(ctx);
    return this.prisma.admissionRequest.findMany({
      where: { instituteId: ctx.instituteId, studentId: me.userId },
      select: ADMISSION_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async createAdmissionRequest(ctx: AccessContext, dto: CreateAdmissionRequestDto, rid?: string) {
    const me = await this.me(ctx);
    const course = await this.prisma.course.findFirst({
      where: {
        id: dto.courseId,
        instituteId: ctx.instituteId,
        deletedAt: null,
        status: 'published',
        OR: [{ branchId: null }, { branchId: me.homeBranchId }],
      },
      select: { id: true, title: true },
    });
    if (!course) throw ApiError.notFound('Course not found');
    if (dto.batchId) {
      const b = await this.prisma.batch.findFirst({
        where: {
          id: dto.batchId,
          instituteId: ctx.instituteId,
          branchId: me.homeBranchId,
          deletedAt: null,
          status: { in: ['upcoming', 'running'] },
          courses: { some: { courseId: dto.courseId } },
        },
        select: { id: true },
      });
      if (!b) throw ApiError.notFound('Batch not found');
    }
    const enrolled = await this.prisma.studentEnrollment.findFirst({
      where: {
        studentId: me.userId,
        status: 'active',
        batch: { courses: { some: { courseId: dto.courseId } } },
      },
      select: { id: true },
    });
    if (enrolled) {
      throw ApiError.conflict('ALREADY_ENROLLED', 'You are already enrolled in this course');
    }
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const r = await tx.admissionRequest.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: me.homeBranchId,
            studentId: me.userId,
            courseId: course.id,
            batchId: dto.batchId ?? null,
            note: dto.note?.trim() || null,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: 'admission_request.created',
            entityType: 'admission_request',
            entityId: r.id,
            instituteId: ctx.instituteId,
            branchId: me.homeBranchId,
            actorUserId: ctx.userId,
            after: { courseId: course.id, batchId: dto.batchId ?? null },
            requestId: rid,
          },
          tx,
        );
        await this.notifications.send(tx, {
          template: 'admission.request_new',
          vars: { student: me.fullName, studentCode: me.studentCode, course: course.title },
          instituteId: ctx.instituteId,
          branchId: me.homeBranchId,
          to: { roles: ['branch_admin', 'super_admin'] },
          data: { admissionRequestId: r.id },
        });
        return r.id;
      });
      return this.prisma.admissionRequest.findUniqueOrThrow({
        where: { id },
        select: ADMISSION_SELECT,
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('REQUEST_PENDING', 'A request for this course is already pending');
      }
      throw e;
    }
  }

  async cancelMyAdmissionRequest(ctx: AccessContext, id: string, rid?: string) {
    const me = await this.me(ctx);
    const res = await this.prisma.admissionRequest.updateMany({
      where: { id, instituteId: ctx.instituteId, studentId: me.userId, status: 'pending' },
      data: { status: 'cancelled', decidedAt: new Date() },
    });
    if (!res.count) throw ApiError.notFound('Pending request not found');
    await this.audit.log({
      action: 'admission_request.cancelled',
      entityType: 'admission_request',
      entityId: id,
      instituteId: ctx.instituteId,
      branchId: me.homeBranchId,
      actorUserId: ctx.userId,
      requestId: rid,
    });
    return this.prisma.admissionRequest.findUniqueOrThrow({
      where: { id },
      select: ADMISSION_SELECT,
    });
  }

  async myCorrectionRequests(ctx: AccessContext) {
    const me = await this.me(ctx);
    const rows = await this.prisma.attendanceCorrectionRequest.findMany({
      where: { instituteId: ctx.instituteId, studentId: me.userId },
      select: CORRECTION_SELECT,
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map(correctionView);
  }

  async createCorrectionRequest(ctx: AccessContext, dto: CreateCorrectionRequestDto, rid?: string) {
    const me = await this.me(ctx);
    // Only the student's OWN existing record (never someone else's / a missing one)
    const rec = await this.prisma.studentAttendance.findFirst({
      where: {
        sessionId: dto.sessionId,
        studentId: me.userId,
        session: { instituteId: ctx.instituteId },
      },
      select: {
        status: true,
        session: {
          select: { branchId: true, sessionDate: true, batch: { select: { name: true } } },
        },
      },
    });
    if (!rec) throw ApiError.notFound('Attendance record not found');
    if (rec.status === dto.requestedStatus) {
      throw ApiError.unprocessable('NO_CHANGE', 'Requested status is the same as the current one');
    }
    const today = localYmd(await this.tz(ctx.instituteId));
    const ageDays = (parseYmd(today).getTime() - rec.session.sessionDate.getTime()) / 86_400_000;
    if (ageDays > CORRECTION_WINDOW_DAYS) {
      throw ApiError.unprocessable(
        'TOO_OLD',
        `Corrections can be requested only for the last ${CORRECTION_WINDOW_DAYS} days`,
      );
    }
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const r = await tx.attendanceCorrectionRequest.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: rec.session.branchId,
            sessionId: dto.sessionId,
            studentId: me.userId,
            currentStatus: rec.status,
            requestedStatus: dto.requestedStatus,
            reason: dto.reason.trim(),
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: 'attendance_correction_request.created',
            entityType: 'attendance_correction_request',
            entityId: r.id,
            instituteId: ctx.instituteId,
            branchId: rec.session.branchId,
            actorUserId: ctx.userId,
            after: { sessionId: dto.sessionId, from: rec.status, to: dto.requestedStatus },
            requestId: rid,
          },
          tx,
        );
        await this.notifications.send(tx, {
          template: 'attendance.correction_request',
          vars: {
            student: me.fullName,
            studentCode: me.studentCode,
            date: ymd(rec.session.sessionDate),
            batch: rec.session.batch.name,
            from: rec.status,
            to: dto.requestedStatus,
          },
          instituteId: ctx.instituteId,
          branchId: rec.session.branchId,
          to: { roles: ['branch_admin', 'super_admin'] },
          data: { correctionRequestId: r.id },
        });
        return r.id;
      });
      return correctionView(
        await this.prisma.attendanceCorrectionRequest.findUniqueOrThrow({
          where: { id },
          select: CORRECTION_SELECT,
        }),
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('REQUEST_PENDING', 'A request for this class is already pending');
      }
      throw e;
    }
  }

  // ------------------------------------------------------------------ admin side
  private scopedWhere(ctx: AccessContext, q: RequestListQueryDto) {
    if (q.branchId && !inScope(ctx, q.branchId)) return null;
    return {
      instituteId: ctx.instituteId,
      branchId: q.branchId ?? branchIdsWhere(ctx),
      ...(q.status ? { status: q.status } : {}),
    };
  }

  async listAdmissionRequests(ctx: AccessContext, q: RequestListQueryDto) {
    const where = this.scopedWhere(ctx, q);
    if (!where) return paged([], 0, q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.admissionRequest.findMany({
        where,
        select: ADMISSION_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.admissionRequest.count({ where }),
    ]);
    return paged(rows, total, q);
  }

  private async pendingAdmission(ctx: AccessContext, id: string) {
    const r = await this.prisma.admissionRequest.findFirst({
      where: { id, instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) },
      select: {
        id: true,
        status: true,
        branchId: true,
        studentId: true,
        courseId: true,
        batchId: true,
        course: { select: { title: true } },
      },
    });
    if (!r) throw ApiError.notFound('Admission request not found');
    if (r.status !== 'pending') {
      throw ApiError.conflict('ALREADY_DECIDED', `Request is already ${r.status}`);
    }
    return r;
  }

  async approveAdmission(ctx: AccessContext, id: string, dto: ApproveAdmissionDto, rid?: string) {
    const r = await this.pendingAdmission(ctx, id);
    const batchId = dto.batchId ?? r.batchId;
    if (!batchId) {
      throw ApiError.unprocessable('BATCH_REQUIRED', 'Choose a batch to approve this request');
    }
    // Batch must teach the requested course (and be in the approver's scope: prepareCreate)
    const teaches = await this.prisma.batchCourse.findFirst({
      where: { batchId, courseId: r.courseId },
      select: { batchId: true },
    });
    if (!teaches)
      throw ApiError.unprocessable('COURSE_MISMATCH', 'This batch does not teach the course');
    // Fee plan is mandatory: no admission without a fee account / EMI schedule
    if (!dto.feePlanId) {
      throw ApiError.unprocessable(
        'FEE_PLAN_REQUIRED',
        'Choose a fee plan to approve this request',
      );
    }
    {
      const plan = await this.prisma.feePlan.findFirst({
        where: {
          id: dto.feePlanId,
          instituteId: ctx.instituteId,
          courseId: r.courseId,
          isActive: true,
        },
        select: { id: true },
      });
      if (!plan) throw ApiError.notFound('Fee plan not found for this course');
    }
    const batch = await this.enrollments.prepareCreate(ctx, {
      batchId,
      feePlanId: dto.feePlanId,
      discount: dto.discount,
    });
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.admissionRequest.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: 'approved',
          decidedById: ctx.userId,
          decidedAt: new Date(),
          decisionNote: dto.note?.trim() || null,
          batchId,
        },
      });
      if (!claimed.count) throw ApiError.conflict('ALREADY_DECIDED', 'Request was already decided');
      const enrollmentId = await this.enrollments.createInTx(
        tx,
        ctx,
        batch,
        r.studentId,
        { batchId, feePlanId: dto.feePlanId, discount: dto.discount },
        rid,
      );
      await tx.studentEnrollment.update({
        where: { id: enrollmentId },
        data: { source: 'online' },
      });
      await tx.admissionRequest.update({ where: { id }, data: { enrollmentId } });
      await this.audit.log(
        {
          action: 'admission_request.approved',
          entityType: 'admission_request',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: r.branchId,
          actorUserId: ctx.userId,
          after: { enrollmentId, batchId, feePlanId: dto.feePlanId ?? null },
          requestId: rid,
        },
        tx,
      );
      await this.notifications.send(tx, {
        template: 'admission.approved',
        vars: { course: r.course.title },
        instituteId: ctx.instituteId,
        branchId: r.branchId,
        to: { userIds: [r.studentId] },
        data: { admissionRequestId: id },
      });
    });
    return this.prisma.admissionRequest.findUniqueOrThrow({
      where: { id },
      select: ADMISSION_SELECT,
    });
  }

  async rejectAdmission(ctx: AccessContext, id: string, dto: RejectDto, rid?: string) {
    const r = await this.pendingAdmission(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.admissionRequest.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: 'rejected',
          decidedById: ctx.userId,
          decidedAt: new Date(),
          decisionNote: dto.note.trim(),
        },
      });
      if (!res.count) throw ApiError.conflict('ALREADY_DECIDED', 'Request was already decided');
      await this.audit.log(
        {
          action: 'admission_request.rejected',
          entityType: 'admission_request',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: r.branchId,
          actorUserId: ctx.userId,
          after: { note: dto.note },
          requestId: rid,
        },
        tx,
      );
      await this.notifications.send(tx, {
        template: 'admission.rejected',
        vars: { course: r.course.title, note: dto.note.trim() },
        instituteId: ctx.instituteId,
        branchId: r.branchId,
        to: { userIds: [r.studentId] },
        data: { admissionRequestId: id },
      });
    });
    return this.prisma.admissionRequest.findUniqueOrThrow({
      where: { id },
      select: ADMISSION_SELECT,
    });
  }

  async listCorrectionRequests(ctx: AccessContext, q: RequestListQueryDto) {
    const where = this.scopedWhere(ctx, q);
    if (!where) return paged([], 0, q);
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.attendanceCorrectionRequest.findMany({
        where,
        select: CORRECTION_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.attendanceCorrectionRequest.count({ where }),
    ]);
    return paged(rows.map(correctionView), total, q);
  }

  private async pendingCorrection(ctx: AccessContext, id: string) {
    const r = await this.prisma.attendanceCorrectionRequest.findFirst({
      where: { id, instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) },
      select: {
        id: true,
        status: true,
        branchId: true,
        sessionId: true,
        studentId: true,
        requestedStatus: true,
        reason: true,
      },
    });
    if (!r) throw ApiError.notFound('Correction request not found');
    if (r.status !== 'pending') {
      throw ApiError.conflict('ALREADY_DECIDED', `Request is already ${r.status}`);
    }
    return r;
  }

  /** Approve = the normal audited correction (attendance_corrections history is kept) */
  async approveCorrection(ctx: AccessContext, id: string, dto: DecisionNoteDto, rid?: string) {
    const r = await this.pendingCorrection(ctx, id);
    const claimed = await this.prisma.attendanceCorrectionRequest.updateMany({
      where: { id, status: 'pending' },
      data: {
        status: 'approved',
        decidedById: ctx.userId,
        decidedAt: new Date(),
        decisionNote: dto.note?.trim() || null,
      },
    });
    if (!claimed.count) throw ApiError.conflict('ALREADY_DECIDED', 'Request was already decided');
    try {
      await this.attendance.correctStudent(
        ctx,
        r.sessionId,
        r.studentId,
        { status: r.requestedStatus, reason: `Student request: ${r.reason}`.slice(0, 300) },
        rid,
      );
    } catch (e) {
      // Correction failed (scope / already changed): put the request back to pending
      await this.prisma.attendanceCorrectionRequest.update({
        where: { id },
        data: { status: 'pending', decidedById: null, decidedAt: null, decisionNote: null },
      });
      throw e;
    }
    await this.prisma.$transaction(async (tx) => {
      await this.audit.log(
        {
          action: 'attendance_correction_request.approved',
          entityType: 'attendance_correction_request',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: r.branchId,
          actorUserId: ctx.userId,
          after: { status: r.requestedStatus },
          requestId: rid,
        },
        tx,
      );
      await this.notifications.send(tx, {
        template: 'attendance.corrected',
        vars: { status: r.requestedStatus },
        instituteId: ctx.instituteId,
        branchId: r.branchId,
        to: { userIds: [r.studentId] },
        data: { correctionRequestId: id },
      });
    });
    return correctionView(
      await this.prisma.attendanceCorrectionRequest.findUniqueOrThrow({
        where: { id },
        select: CORRECTION_SELECT,
      }),
    );
  }

  async rejectCorrection(ctx: AccessContext, id: string, dto: RejectDto, rid?: string) {
    const r = await this.pendingCorrection(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.attendanceCorrectionRequest.updateMany({
        where: { id, status: 'pending' },
        data: {
          status: 'rejected',
          decidedById: ctx.userId,
          decidedAt: new Date(),
          decisionNote: dto.note.trim(),
        },
      });
      if (!res.count) throw ApiError.conflict('ALREADY_DECIDED', 'Request was already decided');
      await this.audit.log(
        {
          action: 'attendance_correction_request.rejected',
          entityType: 'attendance_correction_request',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: r.branchId,
          actorUserId: ctx.userId,
          after: { note: dto.note },
          requestId: rid,
        },
        tx,
      );
      await this.notifications.send(tx, {
        template: 'attendance.correction_rejected',
        vars: { note: dto.note.trim() },
        instituteId: ctx.instituteId,
        branchId: r.branchId,
        to: { userIds: [r.studentId] },
        data: { correctionRequestId: id },
      });
    });
    return correctionView(
      await this.prisma.attendanceCorrectionRequest.findUniqueOrThrow({
        where: { id },
        select: CORRECTION_SELECT,
      }),
    );
  }
}
