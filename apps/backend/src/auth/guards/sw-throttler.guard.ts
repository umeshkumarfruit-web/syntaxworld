import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';

/**
 * Rate limit kis "chabi" par lage:
 * - login: IP + institute + identifier (docs/07: "Login 5/min (IP + identifier)")
 *   -> ek user ko brute-force se bachata hai, aur ek office ke kai log ek IP se login kar sakte hain
 * - online payments: IP + login token (ek Wi-Fi / mobile network par kai students ek IP share
 *   karte hain; ek student ki galti doosre ko block na kare)
 * - register / register send-code: IP + institute + email (branch Wi-Fi par kai students)
 * - baaki: IP
 */
@Injectable()
export class SwThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const ip = String(req.ip ?? 'unknown');
    const url = String(req.originalUrl ?? req.url ?? '');
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (url.endsWith('/auth/login') && typeof body.identifier === 'string') {
      const slug = typeof body.instituteSlug === 'string' ? body.instituteSlug.toLowerCase() : '';
      return `${ip}|${slug}|${body.identifier.trim().toLowerCase().slice(0, 254)}`;
    }
    // Registration (+ email code): IP + email - students at the branch share one Wi-Fi IP.
    // Code guessing is capped separately (5 tries per code).
    if (
      (url.endsWith('/auth/register') || url.endsWith('/auth/register/send-code')) &&
      typeof body.email === 'string'
    ) {
      const slug = typeof body.instituteSlug === 'string' ? body.instituteSlug.toLowerCase() : '';
      return `${ip}|${slug}|${body.email.trim().toLowerCase().slice(0, 254)}`;
    }
    const headers = (req.headers ?? {}) as Record<string, unknown>;
    const authz = headers.authorization;
    if (url.includes('/finance/online-payments') && typeof authz === 'string') {
      return `${ip}|${createHash('sha256').update(authz).digest('hex').slice(0, 24)}`;
    }
    return ip;
  }
}
