import { Logger } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { PrismaService } from '../database/prisma.service';

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

type Row = { hits: number; expires_at: Date; blocked_until: Date | null };

/**
 * Rate limit ki ginti PostgreSQL mein (table rate_limits). Vercel jaise serverless host par har
 * request alag instance par ja sakti hai - memory wali ginti wahan kaam nahi karti, attacker
 * limit se bach jaata. Yahan sab instances ek hi ginti dekhte hain.
 * Fixed window: `ttl` ke andar `limit` se zyada -> `blockDuration` tak 429.
 * DB mein dikkat ho toh request rokte nahi (fail open) - app band na ho; error log hota hai.
 */
export class DbThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger('RateLimit');
  private lastSweep = 0;

  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const k = `${throttlerName}:${key}`.slice(0, 200);
    try {
      const [row] = await this.prisma.$queryRaw<Row[]>`
        INSERT INTO rate_limits (key, hits, expires_at)
        VALUES (${k}, 1, now() + (${ttl}::int * interval '1 millisecond'))
        ON CONFLICT (key) DO UPDATE SET
          hits = CASE
            WHEN rate_limits.expires_at <= now() THEN 1
            WHEN rate_limits.blocked_until > now() THEN rate_limits.hits
            ELSE rate_limits.hits + 1 END,
          expires_at = CASE
            WHEN rate_limits.expires_at <= now()
              THEN now() + (${ttl}::int * interval '1 millisecond')
            ELSE rate_limits.expires_at END,
          blocked_until = CASE
            WHEN rate_limits.blocked_until > now() THEN rate_limits.blocked_until
            ELSE NULL END
        RETURNING hits, expires_at, blocked_until`;
      const now = Date.now();
      let blockedUntil = row.blocked_until?.getTime() ?? 0;
      if (blockedUntil <= now && row.hits > limit && blockDuration > 0) {
        blockedUntil = now + blockDuration;
        await this.prisma.$executeRaw`
          UPDATE rate_limits SET blocked_until = ${new Date(blockedUntil)} WHERE key = ${k}`;
      }
      this.sweep(now);
      const isBlocked = blockedUntil > now;
      return {
        totalHits: row.hits,
        timeToExpire: Math.max(0, Math.ceil((row.expires_at.getTime() - now) / 1000)),
        isBlocked,
        timeToBlockExpire: isBlocked ? Math.ceil((blockedUntil - now) / 1000) : 0,
      };
    } catch (e) {
      this.logger.error(`Rate limit store failed: ${(e as Error).message}`);
      return { totalHits: 0, timeToExpire: Math.ceil(ttl / 1000), isBlocked: false, timeToBlockExpire: 0 };
    }
  }

  /** Purani (khatam) rows kabhi-kabhi saaf - har instance par max 10 min mein ek baar */
  private sweep(now: number) {
    if (now - this.lastSweep < 10 * 60_000) return;
    this.lastSweep = now;
    this.prisma.$executeRaw`
      DELETE FROM rate_limits
      WHERE expires_at < now() - interval '1 hour'
        AND (blocked_until IS NULL OR blocked_until < now())`.catch((e: Error) =>
      this.logger.warn(`Rate limit sweep failed: ${e.message}`),
    );
  }
}
