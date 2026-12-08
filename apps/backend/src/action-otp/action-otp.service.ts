import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { WhatsAppSender } from '../messaging/whatsapp-sender';

export type OtpAction = 'branch.delete' | 'staff.delete';

const TTL_MS = 5 * 60_000;
const RESEND_AFTER_MS = 45_000;
const MAX_ATTEMPTS = 5;

export type OtpSent = { sentTo: string; expiresInSec: number; resendInSec: number };

/** "+919876543210" -> "+91 ••••••3210" */
export const maskPhone = (p: string) => `${p.slice(0, 3)} ••••••${p.slice(-4)}`;

/**
 * Khatarnak kaam se pehle Super Admin ke apne WhatsApp par 6-digit OTP.
 * OTP us user + kaam + target se bandha hai; ek baar hi chalta hai.
 */
@Injectable()
export class ActionOtpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly whatsapp: WhatsAppSender,
    config: ConfigService<Env, true>,
  ) {
    this.key = createHmac('sha256', config.get('JWT_REFRESH_SECRET', { infer: true }))
      .update('sw:action-otp:v1')
      .digest();
  }

  /** OTP hash secret key ke saath (HMAC): DB leak par bhi 6 ank ka code brute-force nahi hota */
  private readonly key: Buffer;

  private hash(userId: string, action: OtpAction, targetId: string, code: string) {
    return createHmac('sha256', this.key).update(`${userId}:${action}:${targetId}:${code}`).digest('hex');
  }

  async request(
    ctx: AccessContext,
    action: OtpAction,
    targetId: string,
    requestId?: string,
  ): Promise<OtpSent> {
    const me = await this.prisma.user.findFirst({
      where: { id: ctx.userId, instituteId: ctx.instituteId, deletedAt: null },
      select: { phone: true },
    });
    if (!me?.phone) {
      throw ApiError.unprocessable(
        'WHATSAPP_NUMBER_MISSING',
        'Add your WhatsApp mobile number first (Staff > your account > Edit) - the delete OTP is sent there',
      );
    }
    if (!this.whatsapp.enabled) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'WHATSAPP_NOT_CONFIGURED',
        'WhatsApp is not set up on the server, so the OTP cannot be sent',
      );
    }
    const now = Date.now();
    const last = await this.prisma.actionOtp.findFirst({
      where: { userId: ctx.userId, action, targetId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    if (last && now - last.createdAt.getTime() < RESEND_AFTER_MS) {
      const wait = Math.ceil((RESEND_AFTER_MS - (now - last.createdAt.getTime())) / 1000);
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'OTP_RESEND_WAIT',
        `Wait ${wait} seconds before asking for a new OTP`,
      );
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // Purane OTP band, naya bano
    await this.prisma.actionOtp.updateMany({
      where: { userId: ctx.userId, action, targetId, consumedAt: null },
      data: { consumedAt: new Date(now) },
    });
    const row = await this.prisma.actionOtp.create({
      data: {
        instituteId: ctx.instituteId,
        userId: ctx.userId,
        action,
        targetId,
        codeHash: this.hash(ctx.userId, action, targetId, code),
        expiresAt: new Date(now + TTL_MS),
      },
      select: { id: true },
    });
    try {
      await this.whatsapp.sendOtp(me.phone, code);
    } catch (e) {
      await this.prisma.actionOtp.delete({ where: { id: row.id } });
      throw e;
    }
    await this.audit.log({
      action: 'security.otp_sent',
      entityType: action.split('.')[0],
      entityId: targetId,
      instituteId: ctx.instituteId,
      actorUserId: ctx.userId,
      after: { purpose: action, channel: 'whatsapp' },
      requestId,
    });
    return {
      sentTo: maskPhone(me.phone),
      expiresInSec: TTL_MS / 1000,
      resendInSec: RESEND_AFTER_MS / 1000,
    };
  }

  /**
   * Code check (transaction ke BAHAR bulao - galat try turant gina jata hai).
   * Wapas aaya id delete wale transaction mein [markUsed] ko do: delete fail hua toh OTP phir chal sakta hai.
   */
  async verify(
    ctx: AccessContext,
    action: OtpAction,
    targetId: string,
    code: string | undefined,
  ): Promise<string> {
    if (!code || !/^\d{6}$/.test(code)) {
      throw ApiError.unprocessable('OTP_REQUIRED', 'Enter the 6-digit OTP sent to your WhatsApp');
    }
    const row = await this.prisma.actionOtp.findFirst({
      where: { userId: ctx.userId, action, targetId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt.getTime() < Date.now()) {
      throw ApiError.unprocessable('OTP_EXPIRED', 'The OTP has expired. Ask for a new one');
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      throw ApiError.unprocessable('OTP_LOCKED', 'Too many wrong tries. Ask for a new OTP');
    }
    const ok = timingSafeEqual(
      Buffer.from(row.codeHash, 'hex'),
      Buffer.from(this.hash(ctx.userId, action, targetId, code), 'hex'),
    );
    if (!ok) {
      const upd = await this.prisma.actionOtp.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      const left = MAX_ATTEMPTS - upd.attempts;
      throw ApiError.unprocessable(
        'OTP_INVALID',
        left > 0
          ? `Wrong OTP. ${left} ${left === 1 ? 'try' : 'tries'} left`
          : 'Too many wrong tries. Ask for a new OTP',
      );
    }
    return row.id;
  }

  /** Ek OTP ek hi baar (do request saath aayein toh ek hi jeete) */
  async markUsed(otpId: string, tx: Prisma.TransactionClient): Promise<void> {
    const used = await tx.actionOtp.updateMany({
      where: { id: otpId, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (used.count !== 1)
      throw ApiError.unprocessable('OTP_EXPIRED', 'The OTP has expired. Ask for a new one');
  }
}
