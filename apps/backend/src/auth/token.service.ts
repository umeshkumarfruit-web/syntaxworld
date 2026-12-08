import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomBytes } from 'node:crypto';
import type { Env } from '../config/env';

export const JWT_ISSUER = 'syntax-world-api';
export const JWT_AUDIENCE = 'syntax-world-clients';
export const RESET_TTL_SECONDS = 15 * 60;

export interface AccessPayload {
  sub: string; // user id
  inst: string; // institute id
  sid: string; // auth session id
  typ: 'access';
}

/** "15m" / "30d" / "3600s" -> milliseconds */
export function durationMs(v: string): number {
  const m = /^(\d+)([smhd])$/.exec(v);
  if (!m) throw new Error(`Invalid duration: ${v}`);
  const unit = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 's' | 'm' | 'h' | 'd'];
  return Number(m[1]) * unit;
}

/**
 * Access token: chhota JWT (HS256, 15 min) - sirf user/institute/session id, permissions NAHI.
 * Refresh token: 32 random bytes (JWT nahi). DB mein sirf HMAC-SHA256 hash (secret ke saath),
 * isliye DB leak hone par bhi token dobara nahi banaya ja sakta.
 */
@Injectable()
export class TokenService {
  readonly accessTtlMs: number;
  readonly refreshTtlMs: number;
  private readonly accessSecret: string;
  private readonly refreshSecret: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<Env, true>,
  ) {
    this.accessSecret = config.get('JWT_ACCESS_SECRET', { infer: true });
    this.refreshSecret = config.get('JWT_REFRESH_SECRET', { infer: true });
    this.accessTtlMs = durationMs(config.get('JWT_ACCESS_EXPIRES_IN', { infer: true }));
    this.refreshTtlMs = durationMs(config.get('JWT_REFRESH_EXPIRES_IN', { infer: true }));
  }

  signAccess(userId: string, instituteId: string, sessionId: string): Promise<string> {
    const payload: Omit<AccessPayload, 'sub'> = {
      inst: instituteId,
      sid: sessionId,
      typ: 'access',
    };
    return this.jwt.signAsync(payload, {
      secret: this.accessSecret,
      algorithm: 'HS256',
      subject: userId,
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: Math.floor(this.accessTtlMs / 1000),
    });
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    const p = await this.jwt.verifyAsync<AccessPayload>(token, {
      secret: this.accessSecret,
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    if (p.typ !== 'access' || !p.sub || !p.inst || !p.sid) throw new Error('Malformed token');
    return p;
  }

  newRefreshToken(): { raw: string; hash: string } {
    const raw = randomBytes(32).toString('base64url');
    return { raw, hash: this.hashRefresh(raw) };
  }

  hashRefresh(raw: string): string {
    return createHmac('sha256', this.refreshSecret).update(raw).digest('hex');
  }

  /** 6-digit OTP ka hash (64 hex, purane CHAR(64) column mein fit). Key refresh secret se derive. */
  codeHash(data: string): string {
    const key = createHmac('sha256', this.refreshSecret).update('sw:otp-code:v1').digest();
    return createHmac('sha256', key).update(data).digest('hex');
  }

  // ------------------------------------------------------- password reset
  /**
   * Reset token = chhota signed JWT (15 min), alag key se (refresh secret se derive).
   * DB table nahi chahiye. Ek hi baar chalta hai: token mein current password hash ka
   * fingerprint hai - password badalte hi purana token apne aap bekaar.
   */
  private get resetKey(): string {
    return createHmac('sha256', this.refreshSecret).update('sw:password-reset:v1').digest('hex');
  }

  passwordFingerprint(passwordHash: string): string {
    return createHmac('sha256', this.resetKey)
      .update(passwordHash)
      .digest('base64url')
      .slice(0, 22);
  }

  signReset(userId: string, instituteId: string, passwordHash: string): Promise<string> {
    return this.jwt.signAsync(
      { inst: instituteId, fp: this.passwordFingerprint(passwordHash), typ: 'pwreset' },
      {
        secret: this.resetKey,
        algorithm: 'HS256',
        subject: userId,
        issuer: JWT_ISSUER,
        audience: 'syntax-world-password-reset',
        expiresIn: RESET_TTL_SECONDS,
      },
    );
  }

  async verifyReset(token: string): Promise<{ sub: string; inst: string; fp: string }> {
    const p = await this.jwt.verifyAsync<{ sub: string; inst: string; fp: string; typ: string }>(
      token,
      {
        secret: this.resetKey,
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: 'syntax-world-password-reset',
      },
    );
    if (p.typ !== 'pwreset' || !p.sub || !p.inst || !p.fp) throw new Error('Malformed token');
    return p;
  }
}
