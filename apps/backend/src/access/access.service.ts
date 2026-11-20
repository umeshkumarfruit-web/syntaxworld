import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import type { AccessContext } from './access-context';
import { PERMISSIONS, ROLE_KEYS, type PermissionKey, type RoleKey } from './permission-catalog';

const KNOWN_PERMS = new Set<string>(PERMISSIONS.map((p) => p.key));
const KNOWN_ROLES = new Set<string>(ROLE_KEYS);

/**
 * AccessContext DB se banata hai: user active? institute active? roles, branch scope, permissions.
 * Har request par chalta hai, isliye role/permission badalte hi turant lagu (token mein permissions nahi).
 */
@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async load(
    userId: string,
    instituteId: string,
    sessionId: string,
  ): Promise<AccessContext | null> {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        instituteId,
        status: 'active',
        deletedAt: null,
        institute: { status: 'active', deletedAt: null },
      },
      select: {
        id: true,
        roles: {
          select: {
            branchId: true,
            branch: { select: { isActive: true, deletedAt: true } },
            role: {
              select: {
                key: true,
                instituteId: true,
                permissions: { select: { permission: { select: { key: true } } } },
              },
            },
          },
        },
      },
    });
    if (!user) return null;

    const roles: AccessContext['roles'] = [];
    const permissions = new Set<PermissionKey>();
    const branchIds = new Set<string>();
    let allBranches = false;

    for (const ur of user.roles) {
      // Sirf system role ya APNE institute ka role maana jayega
      if (ur.role.instituteId !== null && ur.role.instituteId !== instituteId) continue;
      if (!KNOWN_ROLES.has(ur.role.key)) continue;
      // Band (inactive/deleted) branch ka role kuch nahi deta
      if (ur.branchId && (!ur.branch || !ur.branch.isActive || ur.branch.deletedAt)) continue;

      const key = ur.role.key as RoleKey;
      roles.push({ key, branchId: ur.branchId });
      for (const rp of ur.role.permissions) {
        if (KNOWN_PERMS.has(rp.permission.key)) permissions.add(rp.permission.key as PermissionKey);
      }
      if (ur.branchId) branchIds.add(ur.branchId);
      // NULL branch = saari branches - sirf Super Admin ke liye. Student/trainer ka data
      // service layer mein "sirf apna / assigned" filter se aata hai.
      else if (key === 'super_admin') allBranches = true;
    }

    return {
      userId,
      instituteId,
      sessionId,
      roles,
      permissions,
      branchScope: allBranches ? 'all' : [...branchIds],
    };
  }
}
