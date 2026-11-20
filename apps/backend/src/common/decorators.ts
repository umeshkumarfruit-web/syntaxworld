import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { PermissionKey } from '../access/permission-catalog';
import type { AccessContext } from '../access/access-context';

export const IS_PUBLIC = 'sw:isPublic';
export const PERMISSIONS_KEY = 'sw:permissions';
export const ANY_AUTHENTICATED = 'sw:anyAuthenticated';

/** Bina login ke chalne wala route (login, register, health). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Login zaroori + YEH SAARI permissions zaroori. */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/**
 * Koi bhi logged-in user (apna profile, logout). Jaan-boojh kar likhna padta hai:
 * bina @Public / @RequirePermissions / @AnyAuthenticated wala route 403 deta hai (default deny).
 */
export const AnyAuthenticated = () => SetMetadata(ANY_AUTHENTICATED, true);

/** Controller mein current user ka AccessContext. */
export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AccessContext => {
    const req = ctx.switchToHttp().getRequest<Request>();
    return req.access as AccessContext;
  },
);
