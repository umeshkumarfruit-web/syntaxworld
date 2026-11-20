import type { PermissionKey, RoleKey } from './permission-catalog';

/**
 * Har authenticated request ke saath server KHUD banata hai (DB se), client se kabhi nahi.
 * instituteId hamesha token + DB se; branch scope user_roles se.
 */
export interface AccessContext {
  userId: string;
  instituteId: string;
  sessionId: string;
  roles: { key: RoleKey; branchId: string | null }[];
  permissions: ReadonlySet<PermissionKey>;
  /** 'all' = institute ki saari branches (Super Admin); warna allowed branch IDs */
  branchScope: 'all' | readonly string[];
}

declare module 'express' {
  interface Request {
    access?: AccessContext;
  }
}

export function canAccessBranch(ctx: AccessContext, branchId: string): boolean {
  return ctx.branchScope === 'all' || ctx.branchScope.includes(branchId);
}

export function hasRole(ctx: AccessContext, role: RoleKey): boolean {
  return ctx.roles.some((r) => r.key === role);
}
