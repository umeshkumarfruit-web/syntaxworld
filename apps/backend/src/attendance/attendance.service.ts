import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere, inScope } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { batchScopeWhere } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { localHm, localToUtc, localYmd } from '../fees/local-time';
import { parseYmd } from '../fees/money';
import { Prisma } from '../generated/prisma/client';
import { StudentsService } from '../students/students.service';
import { isClassDay, scheduleDays, weekdayOf } from './class-days';
import { AttendanceZonesService } from './zones.service';
import type {
  CheckInDto,
  CorrectStaffAttendanceDto,
  CorrectStudentAttendanceDto,
  DailyQueryDto,
  ManualStaffAttendanceDto,
  MarkAttendanceDto,
  MonthQueryDto,
  RangeQueryDto,
  SessionListQueryDto,
  StudentCheckInDto,
} from './attendance.dto';

export const STAFF_ROLE_KEYS = ['branch_admin', 'trainer', 'accountant'];
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const timeOf = (hm: string) => new Date(`1970-01-01T${hm}:00.000Z`);
const hmOf = (d: Date) => d.toISOString().slice(11, 16);
const pct = (attended: number, total: number) =>
  total ? Math.round((attended * 1000) / total) / 10 : null;

type Counts = { present: number; absent: number; late: number; excused: number };
const zero = (): Counts => ({ present: 0, absent: 0, late: 0, excused: 0 });
const total = (c: Counts) => c.present + c.absent + c.late + c.excused;
/** present + late = class mein aaya */
const withPct = (c: Counts) => ({ ...c, total: total(c), pct: pct(c.present + c.late, total(c)) });

const WEEKDAY_KEYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
type Schedule = { days?: string[]; start?: string; end?: string } | null;
const toMin = (hm: string) => {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
};
const validHm = (v?: string) => (v && /^\d{2}:\d{2}$/.test(v) ? v : undefined);
/** Class shuru hone se kitna pehle self check-in khulta hai */
const CHECKIN_OPEN_BEFORE_MIN = 30;
/** End time na ho toh start ke kitne baad tak */
const CHECKIN_DEFAULT_SPAN_MIN = 180;
/** GPS itna kharab ho (metre) toh check-in nahi */
const MAX_ACCURACY_M = 150;

/**
 * GPS ki galti zone se badi na ho: 30 m ke zone mein ±150 m wali location se bahar khada aadmi
 * bhi "andar" dikh sakta hai. Galti zone ki range (kam se kam 50 m) tak hi maani jaati hai.
 */
function assertAccuracyFits(accuracyM: number | undefined, radiusM: number | null) {
  if (accuracyM === undefined || radiusM === null) return;
  if (accuracyM > Math.max(50, radiusM)) {
    throw ApiError.unprocessable(
      'POOR_LOCATION',
      `Location is not accurate enough (±${Math.round(accuracyM)} m) for this zone. Go near a window or outdoors, turn on GPS and try again.`,
    );
  }
}

/**
 * Attendance (docs/09 + Phase 2 design):
 *  - Student: batch session; trainer sirf aaj aur sirf assigned batch; BA/SA koi bhi din (scope)
 *  - Correction sirf attendance.correct se; purani value + nayi value + reason + kisne/kab
 *    (attendance_corrections + audit_logs). History kabhi chupke se overwrite nahi hoti.
 *  - Staff: geofence check-in/out (location sirf usi waqt), admin manual entry/correction audited
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly students: StudentsService,
    private readonly zones: AttendanceZonesService,
  ) {}

  private async settings(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({
      where: { instituteId },
      select: {
        timezone: true,
        staffShiftStart: true,
        lateGraceMin: true,
        geofenceDefaultRadiusM: true,
      },
    });
    return {
      tz: s?.timezone ?? 'Asia/Kolkata',
      shift: s?.staffShiftStart ?? '09:00',
      grace: s?.lateGraceMin ?? 10,
      radius: s?.geofenceDefaultRadiusM ?? 100,
    };
  }

  /** Client ka branchId: validate (404/403). Na diya ho toh scope ki saari branches. */
  private async branchIds(ctx: AccessContext, branchId?: string): Promise<string[] | undefined> {
    if (branchId) {
      const b = await this.prisma.branch.findFirst({
        where: { id: branchId, deletedAt: null },
        select: { id: true, instituteId: true },
      });
      assertBranchInScope(ctx, b);
      return [b.id];
    }
    return branchIdsWhere(ctx)?.in;
  }

  private isLate(tz: string, s: { shift: string; grace: number }, at: Date): boolean {
    const [h, m] = s.shift.split(':').map(Number);
    const [ch, cm] = localHm(tz, at).split(':').map(Number);
    return ch * 60 + cm > h * 60 + m + s.grace;
  }

  private range(tz: string, from?: string, to?: string) {
    const today = localYmd(tz);
    const f = from ?? `${today.slice(0, 8)}01`;
    const t = to ?? today;
    if (f > t) throw ApiError.unprocessable('INVALID_RANGE', '"from" must be on or before "to"');
    return { from: f, to: t };
  }

  // ================================================================ STUDENTS

  async mark(ctx: AccessContext, dto: MarkAttendanceDto, rid?: string) {
    const { tz } = await this.settings(ctx.instituteId);
    const today = localYmd(tz);
    const day = dto.date ?? today;
    if (day > today)
      throw ApiError.unprocessable('FUTURE_DATE', 'Attendance cannot be marked for a future date');
    if (!ctx.permissions.has('attendance.correct') && day !== today) {
      throw ApiError.unprocessable('ONLY_TODAY', "Trainers can mark only today's attendance");
    }
    const batch = await this.prisma.batch.findFirst({
      where: { AND: [batchScopeWhere(ctx), { id: dto.batchId }] },
      select: {
        id: true,
        branchId: true,
        status: true,
        startDate: true,
        endDate: true,
        schedule: true,
      },
    });
    if (!batch) throw ApiError.notFound('Batch not found');
    if (batch.status !== 'running') {
      throw ApiError.unprocessable('BATCH_NOT_RUNNING', 'Attendance is only for running batches');
    }
    if (day < ymd(batch.startDate) || (batch.endDate && day > ymd(batch.endDate))) {
      throw ApiError.unprocessable('OUTSIDE_BATCH_DATES', 'Date is outside the batch dates');
    }
    if (!isClassDay(batch, day)) {
      throw ApiError.unprocessable(
        'NOT_CLASS_DAY',
        `This batch has no class on ${weekdayOf(day)}. Class days: ${scheduleDays(batch.schedule).join(', ')}`,
      );
    }
    const holiday = await this.prisma.holiday.findFirst({
      where: {
        instituteId: ctx.instituteId,
        holidayDate: parseYmd(day),
        OR: [{ branchId: null }, { branchId: batch.branchId }],
      },
      select: { title: true },
    });
    if (holiday) throw ApiError.unprocessable('HOLIDAY', `${day} is a holiday (${holiday.title})`);

    const ids = dto.records.map((r) => r.studentId);
    if (new Set(ids).size !== ids.length) {
      throw ApiError.unprocessable('DUPLICATE_STUDENT', 'A student appears twice in the list');
    }
    const enrolled = await this.prisma.studentEnrollment.count({
      where: { batchId: batch.id, status: 'active', studentId: { in: ids } },
    });
    if (enrolled !== ids.length) {
      throw ApiError.unprocessable('NOT_ENROLLED', 'Some students are not active in this batch');
    }
    const sched = batch.schedule as { start?: string } | null;
    const startsAt =
      dto.startsAt ?? (sched?.start && /^\d{2}:\d{2}$/.test(sched.start) ? sched.start : '00:00');
    const counts = zero();
    for (const r of dto.records) counts[r.status]++;

    // Students ne branch par khud check-in kiya ho toh session pehle se hai: baaki students
    // (online class / bina check-in wale) trainer yahin jodta hai. Self check-in wale record
    // waise hi rehte hain; badalna ho toh correction.
    const existing = await this.prisma.attendanceSession.findUnique({
      where: {
        batchId_sessionDate_startsAt: {
          batchId: batch.id,
          sessionDate: parseYmd(day),
          startsAt: timeOf(startsAt),
        },
      },
      select: { id: true, records: { select: { studentId: true, source: true } } },
    });
    if (existing) {
      if (existing.records.some((r) => r.source === 'trainer')) {
        throw ApiError.conflict(
          'SESSION_EXISTS',
          'Attendance for this batch, date and time is already marked. Use correction instead.',
        );
      }
      const done = new Set(existing.records.map((r) => r.studentId));
      const rest = dto.records.filter((r) => !done.has(r.studentId));
      const added = zero();
      for (const r of rest) added[r.status]++;
      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceSession.update({
          where: { id: existing.id },
          data: { takenById: ctx.userId },
        });
        if (rest.length) {
          await tx.studentAttendance.createMany({
            data: rest.map((r) => ({
              sessionId: existing.id,
              studentId: r.studentId,
              status: r.status,
              markedById: ctx.userId,
            })),
          });
        }
        await this.audit.log(
          {
            action: 'attendance.marked',
            entityType: 'attendance_session',
            entityId: existing.id,
            instituteId: ctx.instituteId,
            branchId: batch.branchId,
            actorUserId: ctx.userId,
            after: { batchId: batch.id, date: day, startsAt, ...added, selfCheckIns: done.size },
            requestId: rid,
          },
          tx,
        );
      });
      return this.getSession(ctx, existing.id);
    }

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const s = await tx.attendanceSession.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: batch.branchId,
            batchId: batch.id,
            sessionDate: parseYmd(day),
            startsAt: timeOf(startsAt),
            takenById: ctx.userId,
          },
          select: { id: true },
        });
        await tx.studentAttendance.createMany({
          data: dto.records.map((r) => ({
            sessionId: s.id,
            studentId: r.studentId,
            status: r.status,
            markedById: ctx.userId,
          })),
        });
        await this.audit.log(
          {
            action: 'attendance.marked',
            entityType: 'attendance_session',
            entityId: s.id,
            instituteId: ctx.instituteId,
            branchId: batch.branchId,
            actorUserId: ctx.userId,
            after: { batchId: batch.id, date: day, startsAt, ...counts },
            requestId: rid,
          },
          tx,
        );
        return s.id;
      });
      return this.getSession(ctx, id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict(
          'SESSION_EXISTS',
          'Attendance for this batch, date and time is already marked. Use correction instead.',
        );
      }
      throw e;
    }
  }

  // ------------------------------------------------ STUDENT SELF CHECK-IN (app, branch par)

  /** Student ki aaj ki classes (active enrollment, running batch, schedule ka din) + check-in haal */
  async studentToday(ctx: AccessContext) {
    const me = await this.prisma.studentProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true },
    });
    if (!me) throw ApiError.forbidden('Only students can check in');
    const { tz } = await this.settings(ctx.instituteId);
    const now = new Date();
    const today = localYmd(tz, now);
    const day = parseYmd(today);
    const weekday = WEEKDAY_KEYS[day.getUTCDay()];
    const nowMin = toMin(localHm(tz, now));

    const enr = await this.prisma.studentEnrollment.findMany({
      where: {
        studentId: me.userId,
        status: 'active',
        batch: { deletedAt: null, status: 'running', instituteId: ctx.instituteId },
      },
      select: {
        batch: {
          select: {
            id: true,
            code: true,
            name: true,
            branchId: true,
            startDate: true,
            endDate: true,
            schedule: true,
            branch: { select: { id: true, name: true } },
          },
        },
      },
    });
    const batches = enr
      .map((e) => e.batch)
      .filter((b) => {
        const sch = b.schedule as Schedule;
        const inDates = ymd(b.startDate) <= today && (!b.endDate || ymd(b.endDate) >= today);
        return inDates && (!sch?.days?.length || sch.days.includes(weekday));
      });
    if (!batches.length) return { date: today, classes: [] };

    const [holidays, records, fenced] = await Promise.all([
      this.prisma.holiday.findMany({
        where: {
          instituteId: ctx.instituteId,
          holidayDate: day,
          OR: [{ branchId: null }, { branchId: { in: batches.map((b) => b.branchId) } }],
        },
        select: { branchId: true, title: true },
      }),
      this.prisma.studentAttendance.findMany({
        where: {
          studentId: me.userId,
          session: { batchId: { in: batches.map((b) => b.id) }, sessionDate: day },
        },
        select: {
          status: true,
          source: true,
          markedAt: true,
          session: { select: { batchId: true } },
        },
      }),
      this.zones.configuredBranches([...new Set(batches.map((b) => b.branchId))], 'students'),
    ]);

    return {
      date: today,
      classes: batches.map((b) => {
        const sch = b.schedule as Schedule;
        const start = validHm(sch?.start);
        const end = validHm(sch?.end);
        const opensMin = start ? Math.max(0, toMin(start) - CHECKIN_OPEN_BEFORE_MIN) : 0;
        const closesMin = end
          ? toMin(end)
          : start
            ? toMin(start) + CHECKIN_DEFAULT_SPAN_MIN
            : 24 * 60;
        const holiday =
          holidays.find((h) => h.branchId === null || h.branchId === b.branchId)?.title ?? null;
        const rec = records.find((r) => r.session.batchId === b.id) ?? null;
        const window = nowMin < opensMin ? 'not_open' : nowMin > closesMin ? 'closed' : 'open';
        return {
          batch: { id: b.id, code: b.code, name: b.name },
          branch: { id: b.branch.id, name: b.branch.name },
          start: start ?? null,
          end: end ?? null,
          opensAt: start ? hmOf(new Date(opensMin * 60_000)) : null,
          holiday,
          branchLocationSet: fenced.has(b.branchId),
          window,
          canCheckIn: !rec && !holiday && window === 'open',
          record: rec ? { status: rec.status, source: rec.source, markedAt: rec.markedAt } : null,
        };
      }),
    };
  }

  /**
   * Student branch par aakar app se attendance. Location sirf isi waqt; server branch geofence
   * se doori nikalta hai. Bahar ho toh record nahi banta (online class ki attendance trainer lagata hai).
   */
  async studentCheckIn(ctx: AccessContext, dto: StudentCheckInDto, rid?: string) {
    const set = await this.settings(ctx.instituteId);
    const now = new Date();
    const today = await this.studentToday(ctx);
    const c = today.classes.find((x) => x.batch.id === dto.batchId);
    if (!c) throw ApiError.unprocessable('NO_CLASS_TODAY', 'You have no class in this batch today');
    if (c.holiday) throw ApiError.unprocessable('HOLIDAY', `Today is a holiday (${c.holiday})`);
    if (c.record)
      throw ApiError.conflict('ALREADY_MARKED', 'Your attendance for today is already marked');
    if (c.window === 'not_open') {
      throw ApiError.unprocessable('CHECKIN_NOT_OPEN', `Check-in opens at ${c.opensAt}`);
    }
    if (c.window === 'closed') {
      throw ApiError.unprocessable(
        'CHECKIN_CLOSED',
        'Check-in time for this class is over. Ask your trainer.',
      );
    }
    if (dto.clientTime && Math.abs(Date.parse(dto.clientTime) - now.getTime()) > 5 * 60_000) {
      throw ApiError.unprocessable(
        'TIME_DRIFT',
        'Your phone time is wrong. Set automatic time and try again.',
      );
    }
    if (dto.mocked) {
      throw ApiError.unprocessable(
        'MOCK_LOCATION',
        'Fake GPS / mock location is on. Turn it off and try again.',
      );
    }
    if (dto.accuracyM !== undefined && dto.accuracyM > MAX_ACCURACY_M) {
      throw ApiError.unprocessable(
        'POOR_LOCATION',
        'Location is not accurate. Go outdoors or turn on GPS and try again.',
      );
    }
    const fence = await this.zones.check(c.branch.id, 'students', dto.lat, dto.lng, set.radius);
    if (!fence.configured) {
      throw ApiError.unprocessable(
        'BRANCH_LOCATION_UNSET',
        'Branch location is not set. Your trainer will mark your attendance.',
      );
    }
    assertAccuracyFits(dto.accuracyM, fence.radiusM);
    if (!fence.inside) {
      throw ApiError.unprocessable(
        'OUTSIDE_BRANCH',
        `You are ${fence.outsideByM} m outside the attendance zone. Check in when you reach the branch.`,
      );
    }
    const distanceM = fence.distanceM;

    const startsAt = c.start ?? '00:00';
    const late = c.start ? toMin(localHm(set.tz, now)) > toMin(c.start) + set.grace : false;
    const status = late ? 'late' : 'present';
    const sessionDate = parseYmd(today.date);
    try {
      await this.prisma.$transaction(async (tx) => {
        const s = await tx.attendanceSession.upsert({
          where: {
            batchId_sessionDate_startsAt: {
              batchId: c.batch.id,
              sessionDate,
              startsAt: timeOf(startsAt),
            },
          },
          create: {
            instituteId: ctx.instituteId,
            branchId: c.branch.id,
            batchId: c.batch.id,
            sessionDate,
            startsAt: timeOf(startsAt),
            takenById: ctx.userId,
          },
          update: {},
          select: { id: true },
        });
        await tx.studentAttendance.create({
          data: {
            sessionId: s.id,
            studentId: ctx.userId,
            status,
            markedById: ctx.userId,
            source: 'self_checkin',
            distanceM,
          },
        });
        await this.audit.log(
          {
            action: 'attendance.self_check_in',
            entityType: 'attendance_session',
            entityId: s.id,
            instituteId: ctx.instituteId,
            branchId: c.branch.id,
            actorUserId: ctx.userId,
            after: {
              batchId: c.batch.id,
              date: today.date,
              status,
              distanceM,
              accuracyM: dto.accuracyM ?? null,
            },
            requestId: rid,
          },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ALREADY_MARKED', 'Your attendance for today is already marked');
      }
      throw e;
    }
    return { batchId: c.batch.id, date: today.date, status, distanceM, markedAt: now };
  }

  private sessionWhere(ctx: AccessContext): Prisma.AttendanceSessionWhereInput {
    return { instituteId: ctx.instituteId, batch: batchScopeWhere(ctx) };
  }

  async getSession(ctx: AccessContext, id: string) {
    const s = await this.prisma.attendanceSession.findFirst({
      where: { AND: [this.sessionWhere(ctx), { id }] },
      select: {
        id: true,
        sessionDate: true,
        startsAt: true,
        createdAt: true,
        branch: { select: { id: true, code: true } },
        batch: { select: { id: true, code: true, name: true } },
        takenBy: { select: { id: true, email: true, phone: true } },
        records: {
          select: {
            status: true,
            markedAt: true,
            source: true,
            distanceM: true,
            student: { select: { userId: true, studentCode: true, fullName: true } },
          },
          orderBy: { student: { fullName: 'asc' } },
        },
      },
    });
    if (!s) throw ApiError.notFound('Attendance session not found');
    const c = zero();
    for (const r of s.records) c[r.status]++;
    return {
      ...s,
      sessionDate: ymd(s.sessionDate),
      startsAt: hmOf(s.startsAt),
      summary: withPct(c),
      records: s.records.map((r) => ({
        studentId: r.student.userId,
        studentCode: r.student.studentCode,
        fullName: r.student.fullName,
        status: r.status,
        markedAt: r.markedAt,
        source: r.source,
        distanceM: r.distanceM,
      })),
    };
  }

  async listSessions(ctx: AccessContext, q: SessionListQueryDto) {
    const ids = await this.branchIds(ctx, q.branchId);
    const where: Prisma.AttendanceSessionWhereInput = {
      AND: [
        this.sessionWhere(ctx),
        ids ? { branchId: { in: ids } } : {},
        q.batchId ? { batchId: q.batchId } : {},
        q.from || q.to
          ? {
              sessionDate: {
                ...(q.from ? { gte: parseYmd(q.from) } : {}),
                ...(q.to ? { lte: parseYmd(q.to) } : {}),
              },
            }
          : {},
      ],
    };
    const [rows, count] = await this.prisma.$transaction([
      this.prisma.attendanceSession.findMany({
        where,
        select: {
          id: true,
          sessionDate: true,
          startsAt: true,
          branch: { select: { code: true } },
          batch: { select: { id: true, code: true, name: true } },
          takenBy: { select: { email: true, phone: true } },
        },
        orderBy: [{ sessionDate: 'desc' }, { startsAt: 'desc' }],
        ...skipTake(q),
      }),
      this.prisma.attendanceSession.count({ where }),
    ]);
    const groups = await this.prisma.studentAttendance.groupBy({
      by: ['sessionId', 'status'],
      where: { sessionId: { in: rows.map((r) => r.id) } },
      _count: { _all: true },
    });
    const by = new Map<string, Counts>();
    for (const g of groups) {
      const c = by.get(g.sessionId) ?? zero();
      c[g.status] = g._count._all;
      by.set(g.sessionId, c);
    }
    return paged(
      rows.map((r) => ({
        ...r,
        sessionDate: ymd(r.sessionDate),
        startsAt: hmOf(r.startsAt),
        summary: withPct(by.get(r.id) ?? zero()),
      })),
      count,
      q,
    );
  }

  async correctStudent(
    ctx: AccessContext,
    sessionId: string,
    studentId: string,
    dto: CorrectStudentAttendanceDto,
    rid?: string,
  ) {
    const s = await this.prisma.attendanceSession.findFirst({
      where: { AND: [this.sessionWhere(ctx), { id: sessionId }] },
      select: { id: true, batchId: true, branchId: true, sessionDate: true },
    });
    if (!s) throw ApiError.notFound('Attendance session not found');
    const rec = await this.prisma.studentAttendance.findUnique({
      where: { sessionId_studentId: { sessionId, studentId } },
      select: { status: true },
    });
    if (!rec) {
      // Session mein chhoot gaya student: sirf tab jab woh is batch ka student tha
      const e = await this.prisma.studentEnrollment.findFirst({
        where: { batchId: s.batchId, studentId },
        select: { id: true },
      });
      if (!e) throw ApiError.notFound('Student is not part of this batch');
    }
    if (rec?.status === dto.status) {
      throw ApiError.unprocessable('NO_CHANGE', 'Status is already the same');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.studentAttendance.upsert({
        where: { sessionId_studentId: { sessionId, studentId } },
        create: { sessionId, studentId, status: dto.status, markedById: ctx.userId },
        update: { status: dto.status, markedById: ctx.userId, markedAt: new Date() },
      });
      const before = { status: rec?.status ?? null };
      const after = { status: dto.status };
      await tx.attendanceCorrection.create({
        data: {
          instituteId: ctx.instituteId,
          targetType: 'student',
          targetId: `${sessionId}:${studentId}`,
          beforeValue: before,
          afterValue: after,
          reason: dto.reason,
          correctedById: ctx.userId,
        },
      });
      await this.audit.log(
        {
          action: 'attendance.corrected',
          entityType: 'student_attendance',
          entityId: sessionId,
          instituteId: ctx.instituteId,
          branchId: s.branchId,
          actorUserId: ctx.userId,
          before: { studentId, ...before },
          after: { studentId, ...after, reason: dto.reason, date: ymd(s.sessionDate) },
          requestId: rid,
        },
        tx,
      );
    });
    return this.getSession(ctx, sessionId);
  }

  /** Aaj (ya diye din) ka hisaab: har running batch, marked/nahi, absent students */
  async daily(ctx: AccessContext, q: DailyQueryDto) {
    const { tz } = await this.settings(ctx.instituteId);
    const day = q.date ?? localYmd(tz);
    const ids = await this.branchIds(ctx, q.branchId);
    const batches = await this.prisma.batch.findMany({
      where: {
        AND: [batchScopeWhere(ctx), { status: 'running' }, ids ? { branchId: { in: ids } } : {}],
      },
      select: {
        id: true,
        code: true,
        name: true,
        branchId: true,
        schedule: true,
        startDate: true,
        endDate: true,
        branch: { select: { code: true } },
        _count: { select: { enrollments: { where: { status: 'active' } } } },
      },
      orderBy: { code: 'asc' },
    });
    const holidays = await this.prisma.holiday.findMany({
      where: { instituteId: ctx.instituteId, holidayDate: parseYmd(day) },
      select: { branchId: true, title: true },
    });
    const sessions = await this.prisma.attendanceSession.findMany({
      where: { batchId: { in: batches.map((b) => b.id) }, sessionDate: parseYmd(day) },
      select: {
        id: true,
        batchId: true,
        startsAt: true,
        records: {
          select: {
            status: true,
            student: { select: { userId: true, studentCode: true, fullName: true } },
          },
        },
      },
    });
    const all = zero();
    const absent: { studentId: string; studentCode: string; fullName: string; batch: string }[] =
      [];
    const rows = batches.map((b) => {
      const c = zero();
      const mine = sessions.filter((s) => s.batchId === b.id);
      for (const s of mine) {
        for (const r of s.records) {
          c[r.status]++;
          all[r.status]++;
          if (r.status === 'absent') {
            absent.push({
              studentId: r.student.userId,
              studentCode: r.student.studentCode,
              fullName: r.student.fullName,
              batch: b.code,
            });
          }
        }
      }
      const holiday =
        holidays.find((h) => h.branchId === null || h.branchId === b.branchId)?.title ?? null;
      return {
        batch: { id: b.id, code: b.code, name: b.name, branchCode: b.branch.code },
        /** Timetable mein aaj class hai (aur holiday nahi) -> tabhi attendance lagegi */
        classDay: isClassDay(b, day) && !holiday,
        holiday,
        classDays: scheduleDays(b.schedule),
        enrolled: b._count.enrollments,
        sessions: mine.map((s) => ({ id: s.id, startsAt: hmOf(s.startsAt) })),
        marked: mine.length > 0,
        ...withPct(c),
      };
    });
    return {
      date: day,
      totals: {
        batches: rows.filter((r) => r.classDay).length,
        marked: rows.filter((r) => r.classDay && r.marked).length,
        ...withPct(all),
      },
      // class wale batches upar
      batches: [...rows].sort((a, b) => Number(b.classDay) - Number(a.classDay)),
      absent,
    };
  }

  async studentSummary(ctx: AccessContext, studentId: string, q: RangeQueryDto) {
    await this.students.get(ctx, studentId); // scope ke bahar -> 404
    const where: Prisma.StudentAttendanceWhereInput = {
      studentId,
      session: {
        AND: [
          this.sessionWhere(ctx),
          q.from || q.to
            ? {
                sessionDate: {
                  ...(q.from ? { gte: parseYmd(q.from) } : {}),
                  ...(q.to ? { lte: parseYmd(q.to) } : {}),
                },
              }
            : {},
        ],
      },
    };
    const rows = await this.prisma.studentAttendance.findMany({
      where,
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
      orderBy: [{ session: { sessionDate: 'desc' } }],
    });
    const all = zero();
    const byBatch = new Map<
      string,
      { batch: { id: string; code: string; name: string }; c: Counts }
    >();
    for (const r of rows) {
      all[r.status]++;
      const k = r.session.batch.id;
      const e = byBatch.get(k) ?? { batch: r.session.batch, c: zero() };
      e.c[r.status]++;
      byBatch.set(k, e);
    }
    return {
      summary: withPct(all),
      byBatch: [...byBatch.values()].map((e) => ({ batch: e.batch, ...withPct(e.c) })),
      recent: rows.slice(0, 60).map((r) => ({
        sessionId: r.session.id,
        date: ymd(r.session.sessionDate),
        startsAt: hmOf(r.session.startsAt),
        batch: r.session.batch,
        status: r.status,
      })),
    };
  }

  /** Batch-wise %; batchId diya ho toh student-wise bhi */
  async report(ctx: AccessContext, q: RangeQueryDto) {
    const { tz } = await this.settings(ctx.instituteId);
    const { from, to } = this.range(tz, q.from, q.to);
    const ids = await this.branchIds(ctx, q.branchId);
    const sessions = await this.prisma.attendanceSession.findMany({
      where: {
        AND: [
          this.sessionWhere(ctx),
          ids ? { branchId: { in: ids } } : {},
          q.batchId ? { batchId: q.batchId } : {},
          { sessionDate: { gte: parseYmd(from), lte: parseYmd(to) } },
        ],
      },
      select: { id: true, batch: { select: { id: true, code: true, name: true } } },
    });
    const groups = await this.prisma.studentAttendance.groupBy({
      by: ['sessionId', 'studentId', 'status'],
      where: { sessionId: { in: sessions.map((s) => s.id) } },
      _count: { _all: true },
    });
    const batchOf = new Map(sessions.map((s) => [s.id, s.batch]));
    const perBatch = new Map<
      string,
      { batch: { id: string; code: string; name: string }; sessions: number; c: Counts }
    >();
    for (const s of sessions) {
      const e = perBatch.get(s.batch.id) ?? { batch: s.batch, sessions: 0, c: zero() };
      e.sessions++;
      perBatch.set(s.batch.id, e);
    }
    const perStudent = new Map<string, Counts>();
    for (const g of groups) {
      const b = batchOf.get(g.sessionId);
      if (!b) continue;
      perBatch.get(b.id)!.c[g.status] += g._count._all;
      if (q.batchId) {
        const c = perStudent.get(g.studentId) ?? zero();
        c[g.status] += g._count._all;
        perStudent.set(g.studentId, c);
      }
    }
    let students: unknown[] | undefined;
    if (q.batchId) {
      const profiles = await this.prisma.studentProfile.findMany({
        where: { userId: { in: [...perStudent.keys()] } },
        select: { userId: true, studentCode: true, fullName: true },
        orderBy: { fullName: 'asc' },
      });
      students = profiles.map((p) => ({ ...p, ...withPct(perStudent.get(p.userId)!) }));
    }
    return {
      from,
      to,
      batches: [...perBatch.values()].map((e) => ({
        batch: e.batch,
        sessions: e.sessions,
        ...withPct(e.c),
      })),
      ...(students ? { students } : {}),
    };
  }

  // ================================================================ STAFF

  /** Staff jinki koi branch role scope ke andar hai */
  private staffWhere(
    ctx: AccessContext,
    ids?: string[],
    activeOnly = false,
  ): Prisma.StaffProfileWhereInput {
    return {
      instituteId: ctx.instituteId,
      deletedAt: null,
      user: {
        deletedAt: null,
        ...(activeOnly ? { status: 'active' as const } : {}),
        roles: {
          some: {
            role: { key: { in: STAFF_ROLE_KEYS } },
            branchId: ids ? { in: ids } : { not: null },
          },
        },
      },
    };
  }

  private async myBranch(ctx: AccessContext, branchId?: string): Promise<string> {
    const mine = [
      ...new Set(
        ctx.roles
          .filter((r) => r.branchId && STAFF_ROLE_KEYS.includes(r.key))
          .map((r) => r.branchId as string),
      ),
    ];
    if (branchId) {
      if (!mine.includes(branchId)) throw ApiError.forbidden('You are not assigned to this branch');
      return branchId;
    }
    if (mine.length === 1) return mine[0];
    if (!mine.length) throw ApiError.forbidden('No branch assignment for attendance');
    throw ApiError.unprocessable('BRANCH_REQUIRED', 'You work in several branches; send branchId');
  }

  async checkIn(ctx: AccessContext, dto: CheckInDto, rid?: string) {
    const staff = await this.prisma.staffProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: { userId: true },
    });
    if (!staff) throw ApiError.forbidden('Only staff can check in');
    const branchId = await this.myBranch(ctx, dto.branchId);
    const set = await this.settings(ctx.instituteId);
    const now = new Date();
    const day = localYmd(set.tz, now);
    const flags: string[] = [];
    let distanceM: number | null = null;
    let verdict: 'ok' | 'outside_fence' | 'suspicious' = 'ok';
    const configured = (await this.zones.configuredBranches([branchId], 'staff')).has(branchId);
    if (dto.mocked) {
      throw ApiError.unprocessable(
        'MOCK_LOCATION',
        'Fake GPS / mock location is on. Turn it off and try again.',
      );
    }
    // Branch ka zone / location set nahi -> app se attendance nahi (kahin se bhi lag jaati).
    // Branch Admin zone banaye, tab tak manual entry.
    if (!configured) {
      throw ApiError.unprocessable(
        'ZONE_NOT_SET',
        'Attendance zone is not set for your branch yet. Ask your branch admin to set it, or to mark your attendance.',
      );
    }
    if (dto.lat === undefined || dto.lng === undefined) {
      throw ApiError.unprocessable(
        'LOCATION_REQUIRED',
        'Turn on location. Check-in works only inside the attendance zone.',
      );
    } else {
      if (dto.accuracyM !== undefined && dto.accuracyM > MAX_ACCURACY_M) {
        throw ApiError.unprocessable(
          'POOR_LOCATION',
          'Location is not accurate. Go outdoors or turn on GPS and try again.',
        );
      }
      const fence = await this.zones.check(branchId, 'staff', dto.lat, dto.lng, set.radius);
      distanceM = fence.distanceM;
      assertAccuracyFits(dto.accuracyM, fence.radiusM);
      if (!fence.inside) {
        throw ApiError.unprocessable(
          'OUTSIDE_ZONE',
          `You are ${fence.outsideByM} m outside the attendance zone. Check in when you reach the branch.`,
        );
      }
    }
    if (dto.clientTime && Math.abs(Date.parse(dto.clientTime) - now.getTime()) > 5 * 60_000) {
      flags.push('time_drift');
      if (verdict === 'ok') verdict = 'suspicious';
    }
    try {
      const rec = await this.prisma.$transaction(async (tx) => {
        const r = await tx.staffAttendance.create({
          data: {
            instituteId: ctx.instituteId,
            branchId,
            staffId: ctx.userId,
            workDate: parseYmd(day),
            checkInAt: now,
            checkInLat: dto.lat?.toFixed(6) ?? null,
            checkInLng: dto.lng?.toFixed(6) ?? null,
            accuracyM: dto.accuracyM?.toFixed(1) ?? null,
            distanceM,
            clientTime: dto.clientTime ? new Date(dto.clientTime) : null,
            verdict,
            riskFlags: flags.length ? flags : Prisma.JsonNull,
          },
        });
        await this.audit.log(
          {
            action: 'staff_attendance.check_in',
            entityType: 'staff_attendance',
            entityId: r.id,
            instituteId: ctx.instituteId,
            branchId,
            actorUserId: ctx.userId,
            after: { date: day, verdict, distanceM, flags },
            requestId: rid,
          },
          tx,
        );
        return r;
      });
      return this.staffView(set.tz, set, rec);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ALREADY_CHECKED_IN', 'You have already checked in today');
      }
      throw e;
    }
  }

  async checkOut(ctx: AccessContext, dto: CheckInDto, rid?: string) {
    const set = await this.settings(ctx.instituteId);
    const now = new Date();
    const day = localYmd(set.tz, now);
    const rec = await this.prisma.staffAttendance.findUnique({
      where: { staffId_workDate: { staffId: ctx.userId, workDate: parseYmd(day) } },
    });
    if (!rec) throw ApiError.unprocessable('NOT_CHECKED_IN', 'Check in first');
    if (rec.checkOutAt)
      throw ApiError.conflict('ALREADY_CHECKED_OUT', 'You have already checked out');
    // Zone set hai toh check-out bhi zone ke andar se (ghar jaa ke check-out = nakli ghante)
    const zoned = (await this.zones.configuredBranches([rec.branchId], 'staff')).has(rec.branchId);
    if (zoned) {
      if (dto.mocked) {
        throw ApiError.unprocessable(
          'MOCK_LOCATION',
          'Fake GPS / mock location is on. Turn it off and try again.',
        );
      }
      if (dto.lat === undefined || dto.lng === undefined) {
        throw ApiError.unprocessable(
          'LOCATION_REQUIRED',
          'Turn on location. Check-out works only inside the attendance zone.',
        );
      }
      if (dto.accuracyM !== undefined && dto.accuracyM > MAX_ACCURACY_M) {
        throw ApiError.unprocessable(
          'POOR_LOCATION',
          'Location is not accurate. Go outdoors or turn on GPS and try again.',
        );
      }
      const fence = await this.zones.check(rec.branchId, 'staff', dto.lat, dto.lng, set.radius);
      assertAccuracyFits(dto.accuracyM, fence.radiusM);
      if (!fence.inside) {
        throw ApiError.unprocessable(
          'OUTSIDE_ZONE',
          `You are ${fence.outsideByM} m outside the attendance zone. Check out before leaving the branch, or ask your branch admin to fix it.`,
        );
      }
    }
    const updated = await this.prisma.$transaction(async (tx) => {
      const r = await tx.staffAttendance.update({
        where: { id: rec.id },
        data: {
          checkOutAt: now,
          checkOutLat: dto.lat?.toFixed(6) ?? null,
          checkOutLng: dto.lng?.toFixed(6) ?? null,
        },
      });
      await this.audit.log(
        {
          action: 'staff_attendance.check_out',
          entityType: 'staff_attendance',
          entityId: r.id,
          instituteId: ctx.instituteId,
          branchId: r.branchId,
          actorUserId: ctx.userId,
          after: { date: day },
          requestId: rid,
        },
        tx,
      );
      return r;
    });
    return this.staffView(set.tz, set, updated);
  }

  async myToday(ctx: AccessContext) {
    const set = await this.settings(ctx.instituteId);
    const rec = await this.prisma.staffAttendance.findUnique({
      where: { staffId_workDate: { staffId: ctx.userId, workDate: parseYmd(localYmd(set.tz)) } },
    });
    return rec ? this.staffView(set.tz, set, rec) : null;
  }

  private staffView(
    tz: string,
    set: { shift: string; grace: number },
    r: {
      id: string;
      branchId: string;
      workDate: Date;
      checkInAt: Date;
      checkOutAt: Date | null;
      verdict: string;
      distanceM: number | null;
      riskFlags: Prisma.JsonValue;
    },
  ) {
    return {
      id: r.id,
      branchId: r.branchId,
      date: ymd(r.workDate),
      checkIn: localHm(tz, r.checkInAt),
      checkOut: r.checkOutAt ? localHm(tz, r.checkOutAt) : null,
      late: this.isLate(tz, set, r.checkInAt),
      verdict: r.verdict,
      distanceM: r.distanceM,
      riskFlags: (r.riskFlags as string[] | null) ?? [],
    };
  }

  /** Ek din ke saare staff: present / late / absent / leave / holiday */
  async staffDaily(ctx: AccessContext, q: DailyQueryDto) {
    const set = await this.settings(ctx.instituteId);
    const day = q.date ?? localYmd(set.tz);
    const ids = await this.branchIds(ctx, q.branchId);
    const staff = await this.prisma.staffProfile.findMany({
      where: this.staffWhere(ctx, ids, true),
      select: {
        userId: true,
        employeeCode: true,
        fullName: true,
        staffType: true,
        user: {
          select: {
            roles: {
              where: { branchId: ids ? { in: ids } : { not: null } },
              select: { branch: { select: { id: true, code: true } } },
            },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });
    const staffIds = staff.map((s) => s.userId);
    const [recs, leaves, holidays] = await Promise.all([
      this.prisma.staffAttendance.findMany({
        where: { staffId: { in: staffIds }, workDate: parseYmd(day) },
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          staffId: { in: staffIds },
          status: 'approved',
          fromDate: { lte: parseYmd(day) },
          toDate: { gte: parseYmd(day) },
        },
        select: { staffId: true, leaveType: true },
      }),
      this.prisma.holiday.findMany({
        where: { instituteId: ctx.instituteId, holidayDate: parseYmd(day) },
        select: { branchId: true, title: true },
      }),
    ]);
    const recBy = new Map(recs.map((r) => [r.staffId, r]));
    const leaveBy = new Map(leaves.map((l) => [l.staffId, l.leaveType]));
    const totals = {
      staff: staff.length,
      present: 0,
      late: 0,
      absent: 0,
      onLeave: 0,
      holiday: 0,
      flagged: 0,
    };
    const rows = staff.map((s) => {
      const branches = [...new Map(s.user.roles.map((r) => [r.branch!.id, r.branch!])).values()];
      const r = recBy.get(s.userId);
      const hol = holidays.find(
        (h) => h.branchId === null || branches.some((b) => b.id === h.branchId),
      );
      let status: 'present' | 'late' | 'absent' | 'on_leave' | 'holiday';
      const view = r ? this.staffView(set.tz, set, r) : null;
      if (view) status = view.late ? 'late' : 'present';
      else if (leaveBy.has(s.userId)) status = 'on_leave';
      else if (hol) status = 'holiday';
      else status = 'absent';
      if (status === 'present') totals.present++;
      if (status === 'late') {
        totals.present++;
        totals.late++;
      }
      if (status === 'absent') totals.absent++;
      if (status === 'on_leave') totals.onLeave++;
      if (status === 'holiday') totals.holiday++;
      if (view && view.verdict !== 'ok') totals.flagged++;
      return {
        staff: {
          id: s.userId,
          employeeCode: s.employeeCode,
          fullName: s.fullName,
          staffType: s.staffType,
        },
        branches,
        status,
        record: view,
      };
    });
    return { date: day, shiftStart: set.shift, lateGraceMin: set.grace, totals, staff: rows };
  }

  /** Mahine ki report: working days (Sunday + holidays chhod kar, aaj tak) */
  async staffMonthly(ctx: AccessContext, q: MonthQueryDto) {
    const set = await this.settings(ctx.instituteId);
    const today = localYmd(set.tz);
    const first = `${q.month}-01`;
    if (first > today) throw ApiError.unprocessable('FUTURE_MONTH', 'Month is in the future');
    const last = new Date(Date.UTC(Number(q.month.slice(0, 4)), Number(q.month.slice(5, 7)), 0));
    const end = ymd(last) < today ? ymd(last) : today;
    const ids = await this.branchIds(ctx, q.branchId);
    const staff = await this.prisma.staffProfile.findMany({
      where: this.staffWhere(ctx, ids),
      select: {
        userId: true,
        employeeCode: true,
        fullName: true,
        staffType: true,
        user: {
          select: {
            status: true,
            roles: {
              where: { branchId: ids ? { in: ids } : { not: null } },
              select: { branchId: true, branch: { select: { code: true } } },
            },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });
    const staffIds = staff.map((s) => s.userId);
    const [recs, holidays, leaves] = await Promise.all([
      this.prisma.staffAttendance.findMany({
        where: {
          staffId: { in: staffIds },
          workDate: { gte: parseYmd(first), lte: parseYmd(end) },
        },
        select: { staffId: true, workDate: true, checkInAt: true, verdict: true },
      }),
      this.prisma.holiday.findMany({
        where: {
          instituteId: ctx.instituteId,
          holidayDate: { gte: parseYmd(first), lte: parseYmd(end) },
        },
        select: { branchId: true, holidayDate: true },
      }),
      this.prisma.leaveRequest.findMany({
        where: {
          staffId: { in: staffIds },
          status: 'approved',
          fromDate: { lte: parseYmd(end) },
          toDate: { gte: parseYmd(first) },
        },
        select: { staffId: true, fromDate: true, toDate: true },
      }),
    ]);
    const days: string[] = [];
    for (let d = parseYmd(first); ymd(d) <= end; d = new Date(d.getTime() + 86_400_000))
      days.push(ymd(d));
    return {
      month: q.month,
      from: first,
      to: end,
      note: 'Working days exclude Sundays and holidays (up to today)',
      staff: staff.map((s) => {
        const branchIds = s.user.roles.map((r) => r.branchId);
        const work = days.filter(
          (d) =>
            new Date(`${d}T00:00:00Z`).getUTCDay() !== 0 &&
            !holidays.some(
              (h) =>
                ymd(h.holidayDate) === d && (h.branchId === null || branchIds.includes(h.branchId)),
            ),
        );
        const mine = recs.filter((r) => r.staffId === s.userId);
        const present = new Set(mine.map((r) => ymd(r.workDate)));
        const late = mine.filter((r) => this.isLate(set.tz, set, r.checkInAt)).length;
        const leaveDays = work.filter(
          (d) =>
            !present.has(d) &&
            leaves.some(
              (l) => l.staffId === s.userId && ymd(l.fromDate) <= d && ymd(l.toDate) >= d,
            ),
        ).length;
        const presentWork = work.filter((d) => present.has(d)).length;
        return {
          staff: {
            id: s.userId,
            employeeCode: s.employeeCode,
            fullName: s.fullName,
            staffType: s.staffType,
          },
          branches: [...new Set(s.user.roles.map((r) => r.branch?.code))],
          accountStatus: s.user.status,
          workingDays: work.length,
          present: present.size,
          late,
          onLeave: leaveDays,
          absent: Math.max(0, work.length - presentWork - leaveDays),
          flagged: mine.filter((r) => r.verdict !== 'ok').length,
          pct: pct(presentWork, work.length),
        };
      }),
    };
  }

  private async staffInScope(ctx: AccessContext, staffId: string) {
    const s = await this.prisma.staffProfile.findFirst({
      where: { AND: [this.staffWhere(ctx, branchIdsWhere(ctx)?.in), { userId: staffId }] },
      select: {
        userId: true,
        fullName: true,
        user: {
          select: {
            roles: {
              where: { branchId: branchIdsWhere(ctx) ?? { not: null } },
              select: { branchId: true },
            },
          },
        },
      },
    });
    if (!s) throw ApiError.notFound('Staff not found');
    return s;
  }

  async staffHistory(ctx: AccessContext, staffId: string, q: RangeQueryDto) {
    if (staffId !== ctx.userId) await this.staffInScope(ctx, staffId);
    const set = await this.settings(ctx.instituteId);
    const { from, to } = this.range(set.tz, q.from, q.to);
    const recs = await this.prisma.staffAttendance.findMany({
      where: { staffId, workDate: { gte: parseYmd(from), lte: parseYmd(to) } },
      orderBy: { workDate: 'desc' },
    });
    const rows = recs.map((r) => this.staffView(set.tz, set, r));
    return {
      from,
      to,
      summary: {
        present: rows.length,
        late: rows.filter((r) => r.late).length,
        flagged: rows.filter((r) => r.verdict !== 'ok').length,
      },
      records: rows,
    };
  }

  async manualStaff(ctx: AccessContext, dto: ManualStaffAttendanceDto, rid?: string) {
    if (dto.staffId === ctx.userId) throw ApiError.forbidden('You cannot edit your own attendance');
    const s = await this.staffInScope(ctx, dto.staffId);
    const branchId = s.user.roles.find((r) => r.branchId && inScope(ctx, r.branchId))?.branchId;
    if (!branchId) throw ApiError.notFound('Staff not found');
    const set = await this.settings(ctx.instituteId);
    if (dto.date > localYmd(set.tz))
      throw ApiError.unprocessable('FUTURE_DATE', 'Date is in the future');
    if (dto.checkOut && dto.checkOut <= dto.checkIn) {
      throw ApiError.unprocessable('INVALID_TIME', 'Check-out must be after check-in');
    }
    const after = { date: dto.date, checkIn: dto.checkIn, checkOut: dto.checkOut ?? null };
    try {
      const rec = await this.prisma.$transaction(async (tx) => {
        const r = await tx.staffAttendance.create({
          data: {
            instituteId: ctx.instituteId,
            branchId,
            staffId: dto.staffId,
            workDate: parseYmd(dto.date),
            checkInAt: localToUtc(set.tz, dto.date, dto.checkIn),
            checkOutAt: dto.checkOut ? localToUtc(set.tz, dto.date, dto.checkOut) : null,
            verdict: 'ok',
            riskFlags: ['manual_entry'],
          },
        });
        await tx.attendanceCorrection.create({
          data: {
            instituteId: ctx.instituteId,
            targetType: 'staff',
            targetId: r.id,
            beforeValue: { record: null },
            afterValue: after,
            reason: dto.reason,
            correctedById: ctx.userId,
          },
        });
        await this.audit.log(
          {
            action: 'staff_attendance.manual_entry',
            entityType: 'staff_attendance',
            entityId: r.id,
            instituteId: ctx.instituteId,
            branchId,
            actorUserId: ctx.userId,
            after: { staffId: dto.staffId, ...after, reason: dto.reason },
            requestId: rid,
          },
          tx,
        );
        return r;
      });
      return this.staffView(set.tz, set, rec);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict(
          'ATTENDANCE_EXISTS',
          'Attendance for this day exists; use correction',
        );
      }
      throw e;
    }
  }

  async correctStaff(ctx: AccessContext, id: string, dto: CorrectStaffAttendanceDto, rid?: string) {
    if (!dto.checkIn && !dto.checkOut) {
      throw ApiError.unprocessable('NO_CHANGE', 'Send checkIn and/or checkOut');
    }
    const rec = await this.prisma.staffAttendance.findFirst({
      where: { id, instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) },
    });
    if (!rec) throw ApiError.notFound('Attendance record not found');
    if (rec.staffId === ctx.userId) throw ApiError.forbidden('You cannot edit your own attendance');
    const set = await this.settings(ctx.instituteId);
    const day = ymd(rec.workDate);
    const inAt = dto.checkIn ? localToUtc(set.tz, day, dto.checkIn) : rec.checkInAt;
    const outAt = dto.checkOut ? localToUtc(set.tz, day, dto.checkOut) : rec.checkOutAt;
    if (outAt && outAt <= inAt)
      throw ApiError.unprocessable('INVALID_TIME', 'Check-out must be after check-in');
    const before = {
      checkIn: localHm(set.tz, rec.checkInAt),
      checkOut: rec.checkOutAt ? localHm(set.tz, rec.checkOutAt) : null,
    };
    const after = {
      checkIn: localHm(set.tz, inAt),
      checkOut: outAt ? localHm(set.tz, outAt) : null,
    };
    const updated = await this.prisma.$transaction(async (tx) => {
      const r = await tx.staffAttendance.update({
        where: { id },
        data: { checkInAt: inAt, checkOutAt: outAt },
      });
      await tx.attendanceCorrection.create({
        data: {
          instituteId: ctx.instituteId,
          targetType: 'staff',
          targetId: id,
          beforeValue: before,
          afterValue: after,
          reason: dto.reason,
          correctedById: ctx.userId,
        },
      });
      await this.audit.log(
        {
          action: 'staff_attendance.corrected',
          entityType: 'staff_attendance',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: rec.branchId,
          actorUserId: ctx.userId,
          before: { staffId: rec.staffId, date: day, ...before },
          after: { ...after, reason: dto.reason },
          requestId: rid,
        },
        tx,
      );
      return r;
    });
    return this.staffView(set.tz, set, updated);
  }

  /** Dashboard ke liye aaj ka chhota hisaab */
  async todaySummary(ctx: AccessContext, branchId?: string) {
    const [students, staff] = await Promise.all([
      this.daily(ctx, { branchId }),
      ctx.permissions.has('attendance.staff.read') ? this.staffDaily(ctx, { branchId }) : null,
    ]);
    return {
      students: { date: students.date, ...students.totals },
      staff: staff ? { date: staff.date, ...staff.totals } : null,
    };
  }

  /** Mahine-wise student attendance % (chart) */
  async monthlyPct(ctx: AccessContext, months: { month: string }[], branchId?: string) {
    const ids = await this.branchIds(ctx, branchId);
    if (!months.length) return [];
    const from = `${months[0].month}-01`;
    const rows = await this.prisma.$queryRaw<{ month: string; status: string; n: bigint }[]>`
      SELECT to_char(s.session_date, 'YYYY-MM') AS month, a.status::text AS status, count(*) AS n
      FROM student_attendance a JOIN attendance_sessions s ON s.id = a.session_id
      WHERE s.institute_id = ${ctx.instituteId}::uuid
        AND s.session_date >= ${from}::date
        ${ids ? Prisma.sql`AND s.branch_id = ANY(${ids}::uuid[])` : Prisma.empty}
      GROUP BY 1, 2`;
    return months.map((m) => {
      const c = zero();
      for (const r of rows.filter((x) => x.month === m.month))
        c[r.status as keyof Counts] = Number(r.n);
      return { month: m.month, ...withPct(c) };
    });
  }
}
