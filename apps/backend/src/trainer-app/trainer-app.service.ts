import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { hasRole } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { activeAssignmentWhere } from '../batches/batch-scope';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { localYmd } from '../fees/local-time';

const WEEKDAY_KEYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
const dateOnly = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null;
const ymdDate = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

type Schedule = { days?: string[]; start?: string; end?: string } | null;

/**
 * Phase 7: trainer side of the single mobile app.
 * Everything is derived from the logged-in user (ctx.userId); the client never sends a trainer id.
 * Assignments come from TrainerAssignment (active = fromDate <= today and no/ future toDate).
 */
@Injectable()
export class TrainerAppService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async tz(instituteId: string) {
    const s = await this.prisma.instituteSettings.findUnique({ where: { instituteId }, select: { timezone: true } });
    return s?.timezone ?? 'Asia/Kolkata';
  }

  private async staffRow(ctx: AccessContext) {
    const s = await this.prisma.staffProfile.findFirst({
      where: { userId: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: {
        employeeCode: true,
        fullName: true,
        staffType: true,
        subjects: true,
        joinedOn: true,
        photoFileId: true,
        user: {
          select: {
            email: true,
            phone: true,
            status: true,
            roles: {
              select: { role: { select: { key: true, name: true } }, branch: { select: { id: true, code: true, name: true } } },
            },
          },
        },
      },
    });
    if (!s) throw ApiError.notFound('Staff profile not found');
    return s;
  }

  /** Active assignments with batch + course (only batches that are not deleted/cancelled) */
  private assignments(ctx: AccessContext) {
    return this.prisma.trainerAssignment.findMany({
      where: {
        ...activeAssignmentWhere(ctx.userId),
        batch: { instituteId: ctx.instituteId, deletedAt: null, status: { in: ['upcoming', 'running'] } },
      },
      orderBy: { batch: { startDate: 'asc' } },
      select: {
        id: true,
        fromDate: true,
        course: { select: { id: true, code: true, title: true } },
        batch: {
          select: {
            id: true,
            code: true,
            name: true,
            status: true,
            startDate: true,
            endDate: true,
            schedule: true,
            branchId: true,
            branch: { select: { id: true, code: true, name: true } },
            courses: { select: { course: { select: { id: true, code: true, title: true } } } },
            _count: { select: { enrollments: { where: { status: 'active' } } } },
          },
        },
      },
    });
  }

  // ------------------------------------------------------------ profile
  async profile(ctx: AccessContext) {
    const [s, asg] = await Promise.all([this.staffRow(ctx), this.assignments(ctx)]);
    const branches = new Map<string, { id: string; code: string; name: string }>();
    for (const r of s.user.roles) if (r.branch) branches.set(r.branch.id, r.branch);
    const courses = new Map<string, { id: string; code: string; title: string }>();
    for (const a of asg) {
      if (a.course) courses.set(a.course.id, a.course);
      else for (const c of a.batch.courses) courses.set(c.course.id, c.course);
    }
    const batches = new Map<string, { id: string; code: string; name: string; status: string }>();
    for (const a of asg) batches.set(a.batch.id, { id: a.batch.id, code: a.batch.code, name: a.batch.name, status: a.batch.status });
    // No salary or other HR fields here: the trainer sees only what the app needs.
    return {
      id: ctx.userId,
      employeeCode: s.employeeCode,
      fullName: s.fullName,
      staffType: s.staffType,
      subjects: s.subjects,
      joinedOn: dateOnly(s.joinedOn),
      photoFileId: s.photoFileId,
      email: s.user.email,
      phone: s.user.phone,
      status: s.user.status,
      roles: [...new Set(s.user.roles.map((r) => r.role.name))],
      branches: [...branches.values()],
      courses: [...courses.values()],
      batches: [...batches.values()],
    };
  }

  /** Only the photo can be changed by the trainer; name/phone/branch/role are admin-managed */
  async updatePhoto(ctx: AccessContext, photoFileId: string | null, requestId?: string) {
    const s = await this.staffRow(ctx);
    if (photoFileId) {
      const f = await this.prisma.file.findFirst({
        where: { id: photoFileId, instituteId: ctx.instituteId, uploadedById: ctx.userId, deletedAt: null },
        select: { mimeType: true },
      });
      if (!f) throw ApiError.notFound('File not found');
      if (!f.mimeType.startsWith('image/')) throw ApiError.unprocessable('NOT_AN_IMAGE', 'Profile photo must be an image');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.staffProfile.update({ where: { userId: ctx.userId }, data: { photoFileId } });
      await this.audit.log(
        {
          action: 'staff.photo_update',
          entityType: 'staff_profile',
          entityId: ctx.userId,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: { photoFileId: s.photoFileId },
          after: { photoFileId },
          requestId,
        },
        tx,
      );
    });
    return this.profile(ctx);
  }

  // ------------------------------------------------------------ dashboard
  async summary(ctx: AccessContext) {
    if (!hasRole(ctx, 'trainer')) throw ApiError.forbidden('Only trainers have a trainer dashboard');
    const tz = await this.tz(ctx.instituteId);
    const today = localYmd(tz);
    const day = ymdDate(today);
    const weekday = WEEKDAY_KEYS[day.getUTCDay()];
    const monthStart = ymdDate(`${today.slice(0, 8)}01`);

    const asg = await this.assignments(ctx);
    const batchIds = [...new Set(asg.map((a) => a.batch.id))];
    const branchIds = [...new Set(asg.map((a) => a.batch.branchId))];

    const [holidays, sessions, studentRows, monthSessions] = await Promise.all([
      this.prisma.holiday.findMany({
        where: {
          instituteId: ctx.instituteId,
          holidayDate: day,
          OR: [{ branchId: null }, { branchId: { in: branchIds } }],
        },
        select: { branchId: true, title: true },
      }),
      this.prisma.attendanceSession.findMany({
        where: { instituteId: ctx.instituteId, batchId: { in: batchIds }, sessionDate: day },
        select: { id: true, batchId: true, records: { select: { status: true, source: true, studentId: true } } },
      }),
      this.prisma.studentEnrollment.findMany({
        where: { batchId: { in: batchIds }, status: 'active', student: { deletedAt: null } },
        select: { studentId: true },
        distinct: ['studentId'],
      }),
      this.prisma.attendanceSession.count({
        where: { instituteId: ctx.instituteId, takenById: ctx.userId, sessionDate: { gte: monthStart, lte: day } },
      }),
    ]);

    const seen = new Set<string>();
    const batches = [];
    for (const a of asg) {
      const b = a.batch;
      if (seen.has(b.id)) continue;
      seen.add(b.id);
      const sch = b.schedule as Schedule;
      const inDates = dateOnly(b.startDate)! <= today && (!b.endDate || dateOnly(b.endDate)! >= today);
      // No timetable days = class every day (same rule as attendance marking)
      const scheduled =
        b.status === 'running' && inDates && (!sch?.days?.length || sch.days.includes(weekday));
      const holiday = holidays.find((h) => h.branchId === null || h.branchId === b.branchId)?.title ?? null;
      const s = sessions.find((x) => x.batchId === b.id);
      const count = (st: string) => s?.records.filter((r) => r.status === st).length ?? 0;
      batches.push({
        id: b.id,
        code: b.code,
        name: b.name,
        status: b.status,
        startDate: dateOnly(b.startDate),
        endDate: dateOnly(b.endDate),
        schedule: b.schedule,
        branch: b.branch,
        courses: b.courses.map((c) => c.course),
        studentCount: b._count.enrollments,
        today: {
          scheduled,
          holiday,
          session: s
            ? {
                id: s.id,
                present: count('present'),
                late: count('late'),
                absent: count('absent'),
                excused: count('excused'),
                total: s.records.length,
                // false = sirf students ka self check-in hua hai; trainer ko baaki mark karne hain
                marked: s.records.some((r) => r.source === 'trainer'),
                selfCheckIns: s.records
                  .filter((r) => r.source === 'self_checkin')
                  .map((r) => ({ studentId: r.studentId, status: r.status })),
              }
            : null,
        },
      });
    }
    const todayClasses = batches.filter((b) => b.today.scheduled && !b.today.holiday);
    return {
      date: today,
      weekday,
      totals: {
        batches: batches.length,
        students: studentRows.length,
        todayClasses: todayClasses.length,
        pendingAttendance: todayClasses.filter((b) => !b.today.session?.marked).length,
        sessionsThisMonth: monthSessions,
      },
      batches,
    };
  }
}
