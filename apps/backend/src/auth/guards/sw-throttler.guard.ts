import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * Rate limit kis "chabi" par lage:
 * - login: IP + institute + identifier (docs/07: "Login 5/min (IP + identifier)")
 *   -> ek user ko brute-force se bachata hai, aur ek office ke kai log ek IP se login kar sakte hain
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
    return ip;
  }
}
