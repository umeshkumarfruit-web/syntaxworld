import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { generatePassword, hashPassword, passwordProblems } from '../auth/password';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { CreateSuperAdminDto, SetAdminStatusDto, UpdateAdminLoginDto } from './developer.dto';

const ADMIN_ROLES = ['super_admin', 'branch_admin'] as const;
type AdminRoleKey = (typeof ADMIN_ROLES)[number];
const isAdminRole = (k: string): k is AdminRoleKey => (ADMIN_ROLES as readonly string[]).includes(k);

/** Purana (Staff page se hua) delete: audit "before" mein roles/email/phone save hain */
type Snapshot = {
  email: string | null;
  phone: string | null;
  fullName: string | null;
  roles: { key: AdminRoleKey; branchId: string | null }[];
};

export type AdminRow = {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  roles: { key: AdminRoleKey; branch: { id: string; code: string; name: string; deleted: boolean } | null }[];
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  deletedAt: Date | null;
  /** Staff page se delete hua tha: roles/email audit log se wapas aayenge */
  fromSnapshot: boolean;
};

/**
 * Developer console. Sirf `developer.console` permission (developer role) wala.
 * - Delete hamesha SOFT (deleted_at). Login turant band, data DB mein hi rehta hai.
 * - Recover: deleted_at hata ke sab wapas (roles, email, branch ka data).
 * - "Hamesha ke liye delete" sirf Trash se: login hamesha ke liye khatam. Payments/attendance jaisa
 *   itihaas DB mein rehta hai (ERP ka niyam: financial record kabhi delete nahi hota).
 * Har kaam audit log mein `developer.*` naam se.
 */
@Injectable()
export class DeveloperService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------ helpers
  private async purgedIds(ctx: AccessContext, entityType: 'user' | 'branch'): Promise<Set<string>> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        instituteId: ctx.instituteId,
        entityType,
        action: entityType === 'user' ? 'developer.admin.purged' : 'developer.branch.purged',
      },
      select: { entityId: true },
    });
    return new Set(rows.map((r) => r.entityId).filter((v): v is string => !!v));
  }

  /** Staff page wale delete ka snapshot (roles + email/phone) audit log se */
  private async snapshots(ctx: AccessContext, userIds?: string[]): Promise<Map<string, Snapshot>> {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        instituteId: ctx.instituteId,
        entityType: 'user',
        action: 'user.deleted',
        ...(userIds ? { entityId: { in: userIds } } : {}),
      },
      orderBy: { id: 'desc' },
      select: { entityId: true, beforeValue: true },
    });
    const out = new Map<string, Snapshot>();
    for (const r of rows) {
      if (!r.entityId || out.has(r.entityId)) continue;
      const b = (r.beforeValue ?? {}) as Record<string, unknown>;
      const roles = (Array.isArray(b.roles) ? b.roles : [])
        .map((x) => x as { key?: unknown; branchId?: unknown })
        .filter((x) => typeof x.key === 'string' && isAdminRole(x.key))
        .map((x) => ({
          key: x.key as AdminRoleKey,
          branchId: typeof x.branchId === 'string' ? x.branchId : null,
        }));
      if (!roles.length) continue;
      out.set(r.entityId, {
        email: typeof b.email === 'string' ? b.email : null,
        phone: typeof b.phone === 'string' ? b.phone : null,
        fullName: typeof b.fullName === 'string' ? b.fullName : null,
        roles,
      });
    }
    return out;
  }

  private readonly userSelect = {
    id: true,
    email: true,
    phone: true,
    status: true,
    lastLoginAt: true,
    lockedUntil: true,
    createdAt: true,
    deletedAt: true,
    staffProfile: { select: { fullName: true } },
    roles: {
      select: {
        branchId: true,
        role: { select: { key: true } },
        branch: { select: { id: true, code: true, name: true, deletedAt: true } },
      },
    },
  } satisfies Prisma.UserSelect;

  /** Saare Super Admin + Branch Admin (Trash wale bhi), developer khud nahi */
  async listAdmins(ctx: AccessContext): Promise<AdminRow[]> {
    const [purged, snaps] = await Promise.all([this.purgedIds(ctx, 'user'), this.snapshots(ctx)]);
    const users = await this.prisma.user.findMany({
      where: {
        instituteId: ctx.instituteId,
        OR: [
          { roles: { some: { role: { key: { in: [...ADMIN_ROLES] } } } } },
          { id: { in: [...snaps.keys()] }, deletedAt: { not: null } },
        ],
        NOT: { roles: { some: { role: { key: 'developer' } } } },
      },
      orderBy: { createdAt: 'asc' },
      select: this.userSelect,
    });
    const branchIds = new Set<string>();
    for (const s of snaps.values()) for (const r of s.roles) if (r.branchId) branchIds.add(r.branchId);
    const branches = new Map(
      (
        await this.prisma.branch.findMany({
          where: { instituteId: ctx.instituteId, id: { in: [...branchIds] } },
          select: { id: true, code: true, name: true, deletedAt: true },
        })
      ).map((b) => [b.id, b]),
    );

    return users
      .filter((u) => !purged.has(u.id))
      .map((u) => {
        const live = u.roles.filter((r) => isAdminRole(r.role.key));
        const snap = live.length === 0 ? snaps.get(u.id) : undefined;
        const roles = live.length
          ? live.map((r) => ({
              key: r.role.key as AdminRoleKey,
              branch: r.branch
                ? { id: r.branch.id, code: r.branch.code, name: r.branch.name, deleted: !!r.branch.deletedAt }
                : null,
            }))
          : (snap?.roles ?? []).map((r) => {
              const b = r.branchId ? branches.get(r.branchId) : undefined;
              return {
                key: r.key,
                branch: b ? { id: b.id, code: b.code, name: b.name, deleted: !!b.deletedAt } : null,
              };
            });
        return {
          id: u.id,
          fullName: u.staffProfile?.fullName ?? snap?.fullName ?? null,
          email: u.email ?? snap?.email ?? null,
          phone: u.phone ?? snap?.phone ?? null,
          status: u.status,
          roles,
          lastLoginAt: u.lastLoginAt,
          lockedUntil: u.lockedUntil,
          createdAt: u.createdAt,
          deletedAt: u.deletedAt,
          fromSnapshot: !!snap,
        };
      })
      .filter((a) => a.roles.length > 0);
  }

  /** Target admin hai, isi institute ka hai, developer khud nahi, aur purge nahi hua */
  private async getAdmin(ctx: AccessContext, id: string): Promise<AdminRow> {
    if (id === ctx.userId) throw ApiError.forbidden('Use My profile to change your own login');
    const row = (await this.listAdmins(ctx)).find((a) => a.id === id);
    if (!row) throw ApiError.notFound('Admin not found');
    return row;
  }

  private assertActiveAdmin(a: AdminRow) {
    if (a.deletedAt) {
      throw ApiError.conflict('ADMIN_IN_TRASH', 'This admin is in Trash. Recover it first.');
    }
  }

  private revokeSessions(tx: Prisma.TransactionClient, userId: string) {
    return tx.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'developer_action' },
    });
  }

  private log(
    ctx: AccessContext,
    action: string,
    entityType: 'user' | 'branch',
    entityId: string,
    before: Prisma.InputJsonValue,
    after: Prisma.InputJsonValue,
    requestId: string | undefined,
    tx: Prisma.TransactionClient,
  ) {
    return this.audit.log(
      {
        action,
        entityType,
        entityId,
        instituteId: ctx.instituteId,
        branchId: entityType === 'branch' ? entityId : null,
        actorUserId: ctx.userId,
        before,
        after,
        requestId,
      },
      tx,
    );
  }

  private static summary(a: AdminRow) {
    return {
      fullName: a.fullName,
      email: a.email,
      phone: a.phone,
      status: a.status,
      roles: a.roles.map((r) => ({ key: r.key, branchId: r.branch?.id ?? null })),
    };
  }

  // ------------------------------------------------------------------ admins
  /** Naya Super Admin (sab branches ka access). Login details sirf ek baar wapas */
  async createSuperAdmin(ctx: AccessContext, dto: CreateSuperAdminDto, requestId?: string) {
    const plain = dto.password?.length ? dto.password : generatePassword(14);
    const problems = passwordProblems(plain);
    if (problems.length) {
      throw ApiError.unprocessable('WEAK_PASSWORD', `Password needs ${problems.join(', ')}`);
    }
    const role = await this.prisma.role.findFirst({ where: { instituteId: null, key: 'super_admin' } });
    if (!role) throw ApiError.conflict('ROLE_MISSING', 'Super Admin role is missing. Run the seed first.');
    const passwordHash = await hashPassword(plain);
    const phone = dto.phone || null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: { instituteId: ctx.instituteId, email: dto.email, phone, passwordHash, status: 'active' },
        });
        await tx.userRole.create({
          data: { instituteId: ctx.instituteId, userId: u.id, roleId: role.id, branchId: null, grantedById: ctx.userId },
        });
        await this.log(
          ctx,
          'developer.admin.created',
          'user',
          u.id,
          {},
          { email: dto.email, phone, role: 'super_admin', generated: !dto.password?.length },
          requestId,
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('LOGIN_TAKEN', 'This email or phone is already used by another account');
      }
      throw e;
    }
    return { email: dto.email, phone, password: plain, generated: !dto.password?.length };
  }

  async updateLogin(ctx: AccessContext, id: string, dto: UpdateAdminLoginDto, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    this.assertActiveAdmin(a);
    const data: Prisma.UserUpdateInput = {};
    if (dto.email !== undefined && dto.email !== a.email) data.email = dto.email;
    if (dto.phone !== undefined && (dto.phone || null) !== a.phone) data.phone = dto.phone || null;
    const nameChanged = dto.fullName !== undefined && dto.fullName !== a.fullName;
    if (!Object.keys(data).length && !nameChanged) return this.getAdmin(ctx, id);

    try {
      await this.prisma.$transaction(async (tx) => {
        if (Object.keys(data).length) await tx.user.update({ where: { id }, data });
        if (nameChanged) {
          await tx.staffProfile.updateMany({ where: { userId: id }, data: { fullName: dto.fullName } });
        }
        await this.log(
          ctx,
          'developer.admin.login_changed',
          'user',
          id,
          { email: a.email, phone: a.phone, fullName: a.fullName },
          { email: dto.email ?? a.email, phone: dto.phone ?? a.phone, fullName: dto.fullName ?? a.fullName },
          requestId,
          tx,
        );
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('LOGIN_TAKEN', 'This email or phone is already used by another account');
      }
      throw e;
    }
    return this.getAdmin(ctx, id);
  }

  /** Naya password set; sab devices se logout; lock hat jata hai */
  async setPassword(ctx: AccessContext, id: string, password: string | undefined, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    this.assertActiveAdmin(a);
    const plain = password?.length ? password : generatePassword(14);
    const problems = passwordProblems(plain);
    if (problems.length) {
      throw ApiError.unprocessable('WEAK_PASSWORD', `Password needs ${problems.join(', ')}`);
    }
    const passwordHash = await hashPassword(plain);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await this.revokeSessions(tx, id);
      await this.log(
        ctx,
        'developer.admin.password_set',
        'user',
        id,
        { email: a.email },
        { generated: !password?.length, sessionsRevoked: true },
        requestId,
        tx,
      );
    });
    return { email: a.email, phone: a.phone, password: plain, generated: !password?.length };
  }

  async setStatus(ctx: AccessContext, id: string, dto: SetAdminStatusDto, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    this.assertActiveAdmin(a);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: dto.status, ...(dto.status === 'active' ? { failedLoginCount: 0, lockedUntil: null } : {}) },
      });
      if (dto.status === 'blocked') await this.revokeSessions(tx, id);
      await this.log(ctx, 'developer.admin.status_changed', 'user', id, { status: a.status }, { status: dto.status }, requestId, tx);
    });
    return this.getAdmin(ctx, id);
  }

  /** Bina OTP soft delete: roles + email waise hi rehte hain, taaki Recover par sab wapas aaye */
  async deleteAdmin(ctx: AccessContext, id: string, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    this.assertActiveAdmin(a);
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.user.update({ where: { id }, data: { deletedAt: now } });
      await tx.staffProfile.updateMany({ where: { userId: id }, data: { deletedAt: now } });
      await this.revokeSessions(tx, id);
      await this.log(ctx, 'developer.admin.deleted', 'user', id, DeveloperService.summary(a), { deleted: true, otp: false }, requestId, tx);
    });
  }

  async restoreAdmin(ctx: AccessContext, id: string, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    if (!a.deletedAt) throw ApiError.conflict('NOT_IN_TRASH', 'This admin is not in Trash');
    const notes: string[] = [];
    const snap = a.fromSnapshot ? (await this.snapshots(ctx, [id])).get(id) : undefined;

    await this.prisma.$transaction(async (tx) => {
      const data: Prisma.UserUncheckedUpdateInput = {
        deletedAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
      };
      if (snap) {
        // Staff page wala delete: roles aur login (agar kisi aur ne le na liya ho) wapas
        data.status = 'active';
        for (const field of ['email', 'phone'] as const) {
          const v = snap[field];
          if (!v) continue;
          const taken = await tx.user.findFirst({
            where: { instituteId: ctx.instituteId, [field]: v, id: { not: id } },
            select: { id: true },
          });
          if (taken) notes.push(`${field} ${v} is now used by another account - set a new ${field}`);
          else data[field] = v;
        }
        for (const r of snap.roles) {
          const role = await tx.role.findFirst({ where: { instituteId: null, key: r.key }, select: { id: true } });
          if (!role) continue;
          if (r.branchId) {
            const b = await tx.branch.findFirst({
              where: { id: r.branchId, instituteId: ctx.instituteId },
              select: { id: true },
            });
            if (!b) continue;
          }
          const exists = await tx.userRole.findFirst({
            where: { userId: id, roleId: role.id, branchId: r.branchId },
            select: { id: true },
          });
          if (!exists) {
            await tx.userRole.create({
              data: {
                instituteId: ctx.instituteId,
                userId: id,
                roleId: role.id,
                branchId: r.branchId,
                grantedById: ctx.userId,
              },
            });
          }
        }
      }
      await tx.user.update({ where: { id }, data });
      await tx.staffProfile.updateMany({ where: { userId: id }, data: { deletedAt: null } });
      await this.log(ctx, 'developer.admin.restored', 'user', id, { deleted: true }, { ...DeveloperService.summary(a), restored: true }, requestId, tx);
    });
    const after = await this.getAdmin(ctx, id);
    for (const r of after.roles) {
      if (r.branch?.deleted) notes.push(`Branch ${r.branch.code} is in Trash - recover it so this admin can log in`);
    }
    if (!after.email && !after.phone) notes.push('No email/phone - set a login before sharing');
    return { admin: after, notes };
  }

  /**
   * Hamesha ke liye: sirf Trash se. Login (email/phone/password/roles) mita diya jata hai,
   * account ab Recover nahi hoga. Payment/attendance jaisa itihaas DB mein rehta hai.
   */
  async purgeAdmin(ctx: AccessContext, id: string, requestId?: string) {
    const a = await this.getAdmin(ctx, id);
    if (!a.deletedAt) throw ApiError.conflict('NOT_IN_TRASH', 'Move the admin to Trash first');
    const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { email: null, phone: null, passwordHash, status: 'blocked' },
      });
      await tx.userRole.deleteMany({ where: { userId: id } });
      await this.revokeSessions(tx, id);
      await this.log(ctx, 'developer.admin.purged', 'user', id, DeveloperService.summary(a), { purged: true }, requestId, tx);
    });
  }

  // ---------------------------------------------------------------- branches
  async listBranches(ctx: AccessContext) {
    const purged = await this.purgedIds(ctx, 'branch');
    const rows = await this.prisma.branch.findMany({
      where: { instituteId: ctx.instituteId },
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        isActive: true,
        createdAt: true,
        deletedAt: true,
        _count: { select: { homeStudents: true, batches: true } },
        userRoles: {
          where: { role: { key: 'branch_admin' }, user: { deletedAt: null } },
          select: { userId: true },
        },
      },
    });
    return rows
      .filter((b) => !purged.has(b.id))
      .map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        isActive: b.isActive,
        createdAt: b.createdAt,
        deletedAt: b.deletedAt,
        students: b._count.homeStudents,
        batches: b._count.batches,
        admins: b.userRoles.length,
      }));
  }

  private async getBranch(ctx: AccessContext, id: string) {
    const purged = await this.purgedIds(ctx, 'branch');
    const b = await this.prisma.branch.findFirst({
      where: { id, instituteId: ctx.instituteId },
      select: { id: true, code: true, name: true, isActive: true, deletedAt: true },
    });
    if (!b || purged.has(b.id)) throw ApiError.notFound('Branch not found');
    return b;
  }

  /** Bina OTP soft delete. Branch ke admins ka access apne aap band (AccessService deleted branch ko maanta nahi) */
  async deleteBranch(ctx: AccessContext, id: string, requestId?: string) {
    const b = await this.getBranch(ctx, id);
    if (b.deletedAt) throw ApiError.conflict('BRANCH_IN_TRASH', 'Branch is already in Trash');
    await this.prisma.$transaction(async (tx) => {
      await tx.branch.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await this.log(ctx, 'developer.branch.deleted', 'branch', id, { code: b.code, name: b.name, isActive: b.isActive }, { deleted: true, otp: false }, requestId, tx);
    });
  }

  async restoreBranch(ctx: AccessContext, id: string, requestId?: string) {
    const b = await this.getBranch(ctx, id);
    if (!b.deletedAt) throw ApiError.conflict('NOT_IN_TRASH', 'Branch is not in Trash');
    await this.prisma.$transaction(async (tx) => {
      await tx.branch.update({ where: { id }, data: { deletedAt: null, isActive: true } });
      await this.log(ctx, 'developer.branch.restored', 'branch', id, { deleted: true }, { code: b.code, name: b.name, restored: true }, requestId, tx);
    });
  }

  /** Hamesha ke liye Trash se hatana. Students/fees ka data DB mein rehta hai, par Recover nahi hogi */
  async purgeBranch(ctx: AccessContext, id: string, requestId?: string) {
    const b = await this.getBranch(ctx, id);
    if (!b.deletedAt) throw ApiError.conflict('NOT_IN_TRASH', 'Move the branch to Trash first');
    await this.prisma.$transaction(async (tx) => {
      await this.log(ctx, 'developer.branch.purged', 'branch', id, { code: b.code, name: b.name }, { purged: true }, requestId, tx);
    });
  }

  // ---------------------------------------------------------------- activity
  async activity(ctx: AccessContext) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        instituteId: ctx.instituteId,
        OR: [
          { action: { startsWith: 'developer.' } },
          { action: { in: ['user.deleted', 'branch.deleted', 'auth.password_changed'] } },
        ],
      },
      orderBy: { id: 'desc' },
      take: 150,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        beforeValue: true,
        afterValue: true,
        actorUserId: true,
        createdAt: true,
      },
    });
    const actorIds = [...new Set(rows.map((r) => r.actorUserId).filter((v): v is string => !!v))];
    const actors = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, email: true, staffProfile: { select: { fullName: true } } },
        })
      ).map((u) => [u.id, u.staffProfile?.fullName ?? u.email ?? 'User']),
    );
    return rows.map((r) => ({
      id: r.id.toString(),
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      before: r.beforeValue,
      after: r.afterValue,
      actor: r.actorUserId ? (actors.get(r.actorUserId) ?? 'User') : 'System',
      createdAt: r.createdAt,
    }));
  }
}
