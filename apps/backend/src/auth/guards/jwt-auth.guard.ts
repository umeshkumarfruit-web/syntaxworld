import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AccessService } from '../../access/access.service';
import { ApiError } from '../../common/api-error';
import { IS_PUBLIC } from '../../common/decorators';
import { PrismaService } from '../../database/prisma.service';
import { SESSION_REPLACED, SESSION_REPLACED_REASON } from '../session-replaced';
import { TokenService } from '../token.service';

/**
 * Global guard: har route par login zaroori, jab tak @Public() na ho.
 * Token valid + session zinda (logout/revoke turant lagu) + user/institute active.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) throw ApiError.unauthenticated();

    let payload;
    try {
      payload = await this.tokens.verifyAccess(token);
    } catch (e) {
      if ((e as Error).name === 'TokenExpiredError') {
        throw ApiError.unauthenticated('Access token expired', 'TOKEN_EXPIRED');
      }
      throw ApiError.unauthenticated('Invalid access token');
    }

    const session = await this.prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!session) {
      const ended = await this.prisma.authSession.findFirst({
        where: { id: payload.sid, userId: payload.sub },
        select: { revokedReason: true },
      });
      if (ended?.revokedReason === SESSION_REPLACED_REASON) throw SESSION_REPLACED();
      throw ApiError.unauthenticated('Session has ended. Please log in again.', 'SESSION_REVOKED');
    }

    const ctx = await this.access.load(payload.sub, payload.inst, payload.sid);
    if (!ctx) throw ApiError.unauthenticated('Account is not active');

    req.access = ctx;
    return true;
  }
}
