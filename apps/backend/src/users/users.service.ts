import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { branchIdsWhere } from '../access/scope';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { SetStatusDto } from '../staff/staff.dto';
import type { UserListQueryDto } from './users.dto';

const USER_SELECT = {
  id: true,
  email: true,
  phone: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  staffProfile: { select: { fullName: true, employeeCode: true, staffType: true } },
  studentProfile: { select: { fullName: true, studentCode: true, homeBranchId: true } },
  roles: {
    select: {
      id: true,
      branchId: true,
      role: { select: { key: true, name: true } },
    },
  },
} satisfies Prisma.UserSelect;

type UserRow = Prisma.UserGetPayload<{ select: typeof USER_SELECT }>;

/**
 * Institute ke saare login accounts (staff + students) ek jagah.
 * Profile edit apne modules mein: staff -> /staff/:id, students -> students module (Phase 4).
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private view(u: UserRow) {
    return {
      id: u.id,
      email: u.email,
      phone: u.phone,
      status: u.status,
      type: u.staffProfile ? 'staff' : u.studentProfile ? 'student' : 'account',
      name: u.staffProfile?.fullName ?? u.studentProfile?.fullName ?? null,
      code: u.staffProfile?.employeeCode ?? u.studentProfile?.studentCode ?? null,
      roles: u.roles.map((r) => ({
        id: r.id,
        key: r.role.key,
        name: r.role.name,
        branchId: r.branchId,
      })),
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
    };
  }

  /** SA: institute ke saare users. BA: jinka role ya home branch uski branch mein hai. */
  private scopeWhere(ctx: AccessContext): Prisma.UserWhereInput {
    const ids = branchIdsWhere(ctx);
    return {
      instituteId: ctx.instituteId,
      deletedAt: null,
      ...(ids
        ? {
            OR: [
              { roles: { some: { branchId: ids } } },
              { studentProfile: { is: { homeBranchId: ids, deletedAt: null } } },
            ],
          }
        : {}),
    };
  }

  async list(ctx: AccessContext, q: UserListQueryDto) {
    const filters: Prisma.UserWhereInput[] = [this.scopeWhere(ctx)];
    if (q.status) filters.push({ status: q.status });
    if (q.type === 'staff') filters.push({ staffProfile: { isNot: null } });
    if (q.type === 'student') filters.push({ studentProfile: { isNot: null } });
    if (q.q) {
      filters.push({
        OR: [
          { email: { contains: q.q, mode: 'insensitive' } },
          { phone: { contains: q.q } },
          { staffProfile: { is: { fullName: { contains: q.q, mode: 'insensitive' } } } },
          { studentProfile: { is: { fullName: { contains: q.q, mode: 'insensitive' } } } },
        ],
      });
    }
    const where: Prisma.UserWhereInput = { AND: filters };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_SELECT,
        orderBy: { createdAt: 'desc' },
        ...skipTake(q),
      }),
      this.prisma.user.count({ where }),
    ]);
    return paged(
      rows.map((r) => this.view(r)),
      total,
      q,
    );
  }

  async get(ctx: AccessContext, id: string) {
    const u = await this.prisma.user.findFirst({
      where: { AND: [this.scopeWhere(ctx), { id }] },
      select: USER_SELECT,
    });
    if (!u) throw ApiError.notFound('User not found');
    return this.view(u);
  }

  async setStatus(ctx: AccessContext, id: string, dto: SetStatusDto, requestId?: string) {
    if (id === ctx.userId) throw ApiError.forbidden('You cannot change your own status');
    const target = await this.get(ctx, id);
    // Developer account sirf server script se sambhalta hai, app se nahi
    if (target.roles.some((r) => r.key === 'developer')) {
      throw ApiError.forbidden('The developer account cannot be changed from the app');
    }
    const isAdminTarget = target.roles.some(
      (r) => r.key === 'super_admin' || r.key === 'branch_admin',
    );
    // Staff (admin/trainer/accountant) account sirf Super Admin. Branch Admin sirf students.
    if ((isAdminTarget || target.type !== 'student') && !ctx.permissions.has('roles.assign')) {
      throw ApiError.forbidden('Only a Super Admin can block or activate staff accounts');
    }
    if (target.type === 'student' && !ctx.permissions.has('students.update')) {
      throw ApiError.forbidden('You cannot change student accounts');
    }

    await this.prisma.$transaction(
      async (tx) => {
        if (dto.status === 'blocked' && target.roles.some((r) => r.key === 'super_admin')) {
          const others = await tx.userRole.count({
            where: {
              instituteId: ctx.instituteId,
              role: { key: 'super_admin' },
              userId: { not: id },
              user: { status: 'active', deletedAt: null },
            },
          });
          if (others === 0) {
            throw ApiError.conflict('LAST_SUPER_ADMIN', 'The last Super Admin cannot be blocked');
          }
        }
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
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return this.get(ctx, id);
  }
}
