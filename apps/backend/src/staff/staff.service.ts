import { HttpStatus, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type { AccessContext } from '../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../access/scope';
import { ActionOtpService, type OtpSent } from '../action-otp/action-otp.service';
import { AuditService } from '../audit/audit.service';
import { generatePassword, hashPassword, passwordProblems } from '../auth/password';
import { AuthService, normalizePhone } from '../auth/auth.service';
import { ASSIGNABLE_ROLE_KEYS } from '../access/permission-catalog';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type {
  AssignRoleDto,
  CreateStaffDto,
  SetStatusDto,
  StaffListQueryDto,
  UpdateStaffDto,
} from './staff.dto';

const STAFF_SELECT = {
  userId: true,
  employeeCode: true,
  fullName: true,
  staffType: true,
  subjects: true,
  joinedOn: true,
  monthlySalary: true,
  createdAt: true,
  user: {
    select: {
      email: true,
      phone: true,
      status: true,
      lastLoginAt: true,
      roles: {
        select: {
          id: true,
          branchId: true,
          role: { select: { key: true, name: true } },
          branch: { select: { code: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.StaffProfileSelect;

type StaffRow = Prisma.StaffProfileGetPayload<{ select: typeof STAFF_SELECT }>;

const forbidden = (msg: string) => ApiError.forbidden(msg);

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly otp: ActionOtpService,
  ) {}

  private view(ctx: AccessContext, s: StaffRow) {
    const canSeeSalary = ctx.permissions.has('salary.read');
    return {
      id: s.userId,
      employeeCode: s.employeeCode,
      fullName: s.fullName,
      staffType: s.staffType,
      subjects: s.subjects,
      joinedOn: s.joinedOn?.toISOString().slice(0, 10) ?? null,
      monthlySalary: canSeeSalary ? (s.monthlySalary?.toString() ?? null) : undefined,
      email: s.user.email,
      phone: s.user.phone,
      status: s.user.status,
      lastLoginAt: s.user.lastLoginAt,
      roles: s.user.roles.map((r) => ({
        id: r.id,
        key: r.role.key,
        name: r.role.name,
        branchId: r.branchId,
        branch: r.branch,
      })),
      createdAt: s.createdAt,
    };
  }

  /** Staff jo actor ke scope mein hai: SA -> institute ka koi bhi; BA -> jiska role apni branch mein */
  private scopeWhere(ctx: AccessContext): Prisma.StaffProfileWhereInput {
    const ids = branchIdsWhere(ctx);
    return {
      instituteId: ctx.instituteId,
      deletedAt: null,
      ...(ids ? { user: { roles: { some: { branchId: ids } } } } : {}),
    };
  }

  async list(ctx: AccessContext, q: StaffListQueryDto) {
    if (q.branchId) {
      const b = await this.prisma.branch.findFirst({ where: { id: q.branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
    }
    const where: Prisma.StaffProfileWhereInput = {
      AND: [
        this.scopeWhere(ctx),
        q.branchId ? { user: { roles: { some: { branchId: q.branchId } } } } : {},
        q.staffType ? { staffType: q.staffType } : {},
        q.status ? { user: { status: q.status } } : {},
        q.q
          ? {
              OR: [
                { fullName: { contains: q.q, mode: 'insensitive' } },
                { employeeCode: { contains: q.q, mode: 'insensitive' } },
                { user: { email: { contains: q.q, mode: 'insensitive' } } },
              ],
            }
          : {},
      ],
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.staffProfile.findMany({
        where,
        select: STAFF_SELECT,
        orderBy: { fullName: 'asc' },
        ...skipTake(q),
      }),
      this.prisma.staffProfile.count({ where }),
    ]);
    return paged(
      rows.map((r) => this.view(ctx, r)),
      total,
      q,
    );
  }

  async get(ctx: AccessContext, id: string) {
    const s = await this.prisma.staffProfile.findFirst({
      where: { AND: [this.scopeWhere(ctx), { userId: id }] },
      select: STAFF_SELECT,
    });
    if (!s) throw ApiError.notFound('Staff member not found');
    return this.view(ctx, s);
  }

  /** Trainer ke batches (abhi + purane) aur abhi ke batches ke active students */
  async assignments(ctx: AccessContext, id: string) {
    await this.get(ctx, id); // scope check
    const today = new Date(new Date().toISOString().slice(0, 10));
    const rows = await this.prisma.trainerAssignment.findMany({
      where: { trainerId: id, batch: { deletedAt: null, branchId: branchIdsWhere(ctx) } },
      select: {
        id: true,
        fromDate: true,
        toDate: true,
        course: { select: { id: true, code: true, title: true } },
        batch: {
          select: {
            id: true,
            code: true,
            name: true,
            status: true,
            branch: { select: { code: true } },
            _count: { select: { enrollments: { where: { status: 'active' } } } },
          },
        },
      },
      orderBy: { fromDate: 'desc' },
    });
    const current = rows.filter((r) => r.fromDate <= today && (!r.toDate || r.toDate >= today));
    const students = await this.prisma.studentEnrollment.findMany({
      where: { status: 'active', batchId: { in: current.map((r) => r.batch.id) } },
      select: {
        batch: { select: { code: true } },
        student: { select: { userId: true, studentCode: true, fullName: true } },
      },
      orderBy: { student: { fullName: 'asc' } },
      take: 500,
    });
    const d = (x: Date | null) => x?.toISOString().slice(0, 10) ?? null;
    return {
      assignments: rows.map((r) => ({
        id: r.id,
        current: current.includes(r),
        fromDate: d(r.fromDate),
        toDate: d(r.toDate),
        course: r.course,
        batch: { ...r.batch, enrolled: r.batch._count.enrollments, _count: undefined },
      })),
      students: students.map((e) => ({
        ...e.student,
        id: e.student.userId,
        batchCode: e.batch.code,
      })),
    };
  }

  async create(ctx: AccessContext, dto: CreateStaffDto, requestId?: string) {
    // Branch Admin sirf Trainer bana sakta hai; Branch Admin banana role-assign authority hai (SA)
    if (dto.staffType === 'branch_admin' && !ctx.permissions.has('roles.assign')) {
      throw forbidden('Only a Super Admin can create Branch Admins');
    }
    if (dto.monthlySalary !== undefined && !ctx.permissions.has('salary.manage')) {
      throw forbidden('You cannot set salary');
    }
    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, deletedAt: null, isActive: true },
      select: { id: true, instituteId: true },
    });
    assertBranchInScope(ctx, branch);

    const phone = dto.phone ? normalizePhone(dto.phone) : null;
    if (dto.phone && !phone) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid phone number');
    }
    const role = await this.prisma.role.findFirstOrThrow({
      where: { instituteId: null, key: dto.staffType },
    });

    // Admin ne password diya to wahi; warna ek baar dikhne wala temporary password
    if (dto.password) {
      const problems = passwordProblems(dto.password);
      if (problems.length) {
        throw ApiError.unprocessable('WEAK_PASSWORD', 'Password is too weak', problems);
      }
    }
    const temporaryPassword = dto.password ? null : generatePassword(14);
    const passwordHash = await hashPassword(dto.password ?? (temporaryPassword as string));

    for (let attempt = 0; attempt < 5; attempt++) {
      const employeeCode = `EMP-${new Date().getFullYear()}-${String(randomInt(100_000)).padStart(5, '0')}`;
      try {
        const userId = await this.prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              instituteId: ctx.instituteId,
              email: dto.email,
              phone,
              passwordHash,
              status: 'active',
            },
            select: { id: true },
          });
          await tx.staffProfile.create({
            data: {
              userId: u.id,
              instituteId: ctx.instituteId,
              employeeCode,
              fullName: dto.fullName,
              staffType: dto.staffType,
              subjects: dto.subjects,
              joinedOn: dto.joinedOn ? new Date(dto.joinedOn) : undefined,
              monthlySalary: dto.monthlySalary?.toFixed(2),
            },
          });
          await tx.userRole.create({
            data: {
              instituteId: ctx.instituteId,
              userId: u.id,
              roleId: role.id,
              branchId: branch.id,
              grantedById: ctx.userId,
            },
          });
          await this.audit.log(
            {
              action: 'staff.created',
              entityType: 'user',
              entityId: u.id,
              instituteId: ctx.instituteId,
              branchId: branch.id,
              actorUserId: ctx.userId,
              after: { staffType: dto.staffType, employeeCode, email: dto.email },
              requestId,
            },
            tx,
          );
          return u.id;
        });
        // Temporary password SIRF is response mein, ek baar (kahin save/log nahi)
        return { staff: await this.get(ctx, userId), temporaryPassword };
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
          const target = JSON.stringify(e.meta ?? {});
          if (target.includes('employee_code') || target.includes('employeeCode')) continue;
          throw ApiError.conflict(
            'ACCOUNT_EXISTS',
            'A user with this email or phone already exists',
          );
        }
        throw e;
      }
    }
    throw new Error('Could not generate a unique employee code');
  }

  async update(ctx: AccessContext, id: string, dto: UpdateStaffDto, requestId?: string) {
    const before = await this.get(ctx, id);
    if (dto.monthlySalary !== undefined && !ctx.permissions.has('salary.manage')) {
      throw forbidden('Only a Super Admin can change salary');
    }
    await this.assertCanManage(ctx, before);
    const phone = dto.phone ? normalizePhone(dto.phone) : undefined;
    if (dto.phone && !phone) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid phone number');
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.staffProfile.update({
          where: { userId: id },
          data: {
            fullName: dto.fullName,
            subjects: dto.subjects,
            joinedOn: dto.joinedOn ? new Date(dto.joinedOn) : undefined,
            monthlySalary: dto.monthlySalary?.toFixed(2),
          },
        });
        if (phone) await tx.user.update({ where: { id }, data: { phone } });
        await this.audit.log(
          {
            action: dto.monthlySalary !== undefined ? 'staff.salary_changed' : 'staff.updated',
            entityType: 'user',
            entityId: id,
            instituteId: ctx.instituteId,
            actorUserId: ctx.userId,
            before: {
              fullName: before.fullName,
              phone: before.phone,
              subjects: before.subjects,
              monthlySalary: before.monthlySalary ?? null,
            },
            after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
            requestId,
          },
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ACCOUNT_EXISTS', 'This phone number is already used');
      }
      throw e;
    }
    return this.get(ctx, id);
  }

  async setStatus(ctx: AccessContext, id: string, dto: SetStatusDto, requestId?: string) {
    if (id === ctx.userId) throw forbidden('You cannot change your own status');
    const target = await this.get(ctx, id);
    await this.assertCanManage(ctx, target);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status: dto.status } });
      if (dto.status === 'blocked') {
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await this.audit.log(
        {
          action: dto.status === 'blocked' ? 'user.blocked' : 'user.activated',
          entityType: 'user',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: { status: target.status },
          after: { status: dto.status, reason: dto.reason ?? null },
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx, id);
  }

  /**
   * Account delete (soft): login hamesha ke liye band, list se gayab, email/phone free (dobara use ho sake).
   * History (fees, attendance, audit) bachi rehti hai. Sirf Super Admin (controller par roles.assign).
   */
  /** Admin account (Branch Admin / Super Admin) delete par Super Admin ke WhatsApp OTP zaroori */
  private static needsOtp(roles: { key: string }[]) {
    return roles.some((r) => r.key === 'branch_admin' || r.key === 'super_admin');
  }

  async requestDeleteOtp(ctx: AccessContext, id: string, requestId?: string): Promise<OtpSent> {
    if (id === ctx.userId) throw forbidden('You cannot delete your own account');
    const target = await this.get(ctx, id);
    await this.assertCanManage(ctx, target);
    if (!StaffService.needsOtp(target.roles)) {
      throw ApiError.unprocessable('OTP_NOT_NEEDED', 'This account can be deleted without an OTP');
    }
    return this.otp.request(ctx, 'staff.delete', id, requestId);
  }

  async remove(ctx: AccessContext, id: string, reason?: string, requestId?: string, otp?: string) {
    if (id === ctx.userId) throw forbidden('You cannot delete your own account');
    const target = await this.get(ctx, id);
    await this.assertCanManage(ctx, target);
    const otpId = StaffService.needsOtp(target.roles)
      ? await this.otp.verify(ctx, 'staff.delete', id, otp)
      : null;
    await this.prisma.$transaction(async (tx) => {
      if (otpId) await this.otp.markUsed(otpId, tx);
      if (target.roles.some((r) => r.key === 'super_admin')) {
        const remaining = await tx.userRole.count({
          where: {
            instituteId: ctx.instituteId,
            role: { key: 'super_admin' },
            userId: { not: id },
            user: { status: 'active', deletedAt: null },
          },
        });
        if (remaining === 0) {
          throw ApiError.conflict('LAST_SUPER_ADMIN', 'The last Super Admin cannot be deleted');
        }
      }
      const now = new Date();
      await tx.user.update({
        where: { id },
        data: { deletedAt: now, status: 'blocked', email: null, phone: null },
      });
      await tx.staffProfile.update({ where: { userId: id }, data: { deletedAt: now } });
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: now },
      });
      // Trainer ke chal rahe batch assignments aaj band
      await tx.trainerAssignment.updateMany({
        where: { trainerId: id, toDate: null },
        data: { toDate: now },
      });
      await this.audit.log(
        {
          action: 'user.deleted',
          entityType: 'user',
          entityId: id,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: {
            fullName: target.fullName,
            employeeCode: target.employeeCode,
            email: target.email,
            phone: target.phone,
            roles: target.roles.map((r) => ({ key: r.key, branchId: r.branchId })),
          },
          after: {
            deleted: true,
            reason: reason ?? null,
            ...(otpId ? { verifiedBy: 'whatsapp_otp' } : {}),
          },
          requestId,
        },
        tx,
      );
    });
  }

  /** Staff ko reset link bhejna (SA: koi bhi staff; BA: sirf apni branch ke trainers). Khud ke liye nahi. */
  async sendPasswordReset(ctx: AccessContext, id: string, requestId?: string) {
    if (id === ctx.userId) throw forbidden('Use change-password for your own account');
    const target = await this.get(ctx, id);
    await this.assertCanManage(ctx, target);
    return this.auth.sendResetLinkFor(ctx, id, requestId);
  }

  /** Branch Admin sirf trainers ko manage kar sakta hai (doosre admins / super admin ko nahi) */
  private async assertCanManage(ctx: AccessContext, target: { roles: { key: string }[] }) {
    if (ctx.permissions.has('roles.assign')) return;
    if (target.roles.some((r) => r.key === 'branch_admin' || r.key === 'super_admin')) {
      throw forbidden('You can only manage trainers and branch employees');
    }
  }

  // ------------------------------------------------------------- roles
  private async targetUser(ctx: AccessContext, id: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true, staffProfile: { select: { staffType: true } } },
    });
    if (!u) throw ApiError.notFound('User not found');
    return u;
  }

  async assignRole(ctx: AccessContext, id: string, dto: AssignRoleDto, requestId?: string) {
    if (id === ctx.userId) throw forbidden('You cannot change your own roles');
    await this.targetUser(ctx, id);
    const role = await this.prisma.role.findFirst({
      where: {
        id: dto.roleId,
        OR: [{ instituteId: null, key: { in: [...ASSIGNABLE_ROLE_KEYS] } }, { instituteId: ctx.instituteId }],
      },
      select: { id: true, key: true },
    });
    if (!role) throw ApiError.notFound('Role not found');
    if (role.key === 'student') {
      throw ApiError.unprocessable('ROLE_NOT_ASSIGNABLE', 'Student role comes from admission');
    }

    let branchId: string | null = dto.branchId ?? null;
    if (role.key === 'super_admin') {
      if (branchId) {
        throw ApiError.unprocessable(
          'INVALID_SCOPE',
          'Super Admin role covers all branches; branchId must be null',
        );
      }
    } else {
      if (!branchId)
        throw ApiError.unprocessable('INVALID_SCOPE', 'branchId is required for this role');
      const b = await this.prisma.branch.findFirst({ where: { id: branchId, deletedAt: null } });
      assertBranchInScope(ctx, b);
      branchId = b.id;
    }

    try {
      const ur = await this.prisma.$transaction(async (tx) => {
        const created = await tx.userRole.create({
          data: {
            instituteId: ctx.instituteId,
            userId: id,
            roleId: role.id,
            branchId,
            grantedById: ctx.userId,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: 'role.assigned',
            entityType: 'user',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId,
            actorUserId: ctx.userId,
            after: { role: role.key, branchId, userRoleId: created.id },
            requestId,
          },
          tx,
        );
        return created;
      });
      return { userRoleId: ur.id, role: role.key, branchId };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ROLE_ALREADY_ASSIGNED', 'User already has this role');
      }
      throw e;
    }
  }

  async removeRole(
    ctx: AccessContext,
    id: string,
    userRoleId: string,
    requestId?: string,
  ): Promise<void> {
    if (id === ctx.userId) throw forbidden('You cannot change your own roles');
    await this.targetUser(ctx, id);
    await this.prisma.$transaction(
      async (tx) => {
        const ur = await tx.userRole.findFirst({
          where: { id: userRoleId, userId: id, instituteId: ctx.instituteId },
          select: { id: true, branchId: true, role: { select: { key: true } } },
        });
        if (!ur) throw ApiError.notFound('Role assignment not found');
        if (ur.role.key === 'super_admin') {
          const remaining = await tx.userRole.count({
            where: {
              instituteId: ctx.instituteId,
              role: { key: 'super_admin' },
              id: { not: ur.id },
              user: { status: 'active', deletedAt: null },
            },
          });
          if (remaining === 0) {
            throw ApiError.conflict('LAST_SUPER_ADMIN', 'The last Super Admin cannot be removed');
          }
        }
        await tx.userRole.delete({ where: { id: ur.id } });
        await this.audit.log(
          {
            action: 'role.removed',
            entityType: 'user',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId: ur.branchId,
            actorUserId: ctx.userId,
            before: { role: ur.role.key, branchId: ur.branchId, userRoleId: ur.id },
            requestId,
          },
          tx,
        );
      },
      // Do Super Admin ek saath ek-doosre ko hatayein, tab bhi ek bache
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }
}
