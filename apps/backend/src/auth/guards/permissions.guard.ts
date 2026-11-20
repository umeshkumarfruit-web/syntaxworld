import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import type { PermissionKey } from '../../access/permission-catalog';
import { ApiError } from '../../common/api-error';
import { ANY_AUTHENTICATED, IS_PUBLIC, PERMISSIONS_KEY } from '../../common/decorators';

/**
 * Global guard (JwtAuthGuard ke baad).
 * - @RequirePermissions(...) -> user ke paas SAARI honi chahiye
 * - @AnyAuthenticated()      -> koi bhi logged-in user
 * - kuch bhi declare nahi    -> 403 (DEFAULT DENY: naya route galti se khula nahi rahega)
 * Branch / own-data scope service layer check karti hai (AccessContext.branchScope).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const ctx = req.access;
    if (!ctx) throw ApiError.unauthenticated();

    const required = this.reflector.getAllAndOverride<PermissionKey[] | undefined>(
      PERMISSIONS_KEY,
      targets,
    );
    if (required && required.length > 0) {
      if (required.every((p) => ctx.permissions.has(p))) return true;
      throw ApiError.forbidden();
    }
    if (this.reflector.getAllAndOverride<boolean>(ANY_AUTHENTICATED, targets)) return true;

    throw ApiError.forbidden('Route has no access rule');
  }
}
