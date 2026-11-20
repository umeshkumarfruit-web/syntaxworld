import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../database/prisma.service';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  instituteId?: string | null;
  branchId?: string | null;
  actorUserId?: string | null;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  ip?: string | null;
  requestId?: string | null;
}

/** Keys jo audit metadata mein kabhi save nahi hongi */
const SECRET_KEYS = /pass(word)?|token|secret|hash|otp|cvv|card/i;

function scrub(value: Prisma.InputJsonValue | undefined): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value))
    return value.map((v) => scrub(v as Prisma.InputJsonValue)) as Prisma.InputJsonValue;
  const out: Record<string, Prisma.InputJsonValue> = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEYS.test(k)) continue;
    out[k] = scrub(v as Prisma.InputJsonValue) as Prisma.InputJsonValue;
  }
  return out;
}

function safeIp(ip?: string | null): string | null {
  if (!ip) return null;
  const v = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  return /^[0-9a-fA-F:.]{2,45}$/.test(v) ? v : null;
}

/**
 * Append-only audit log (DB trigger UPDATE/DELETE rokta hai).
 * tx diya ho toh usi transaction mein likhta hai (business change + audit ek saath).
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Prisma.TransactionClient): Promise<void> {
    const db = tx ?? this.prisma;
    const data: Prisma.AuditLogUncheckedCreateInput = {
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      instituteId: entry.instituteId ?? null,
      branchId: entry.branchId ?? null,
      actorUserId: entry.actorUserId ?? null,
      beforeValue: scrub(entry.before),
      afterValue: scrub(entry.after),
      ip: safeIp(entry.ip),
      requestId: entry.requestId ?? null,
    };
    if (tx) {
      await db.auditLog.create({ data });
      return;
    }
    try {
      await db.auditLog.create({ data });
    } catch (e) {
      // Audit fail hone par request fail nahi karte (bahar ke tx ke bina) - lekin log zaroor
      this.logger.error(`Audit write failed for ${entry.action}: ${(e as Error).message}`);
    }
  }
}
