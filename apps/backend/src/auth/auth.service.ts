import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import type {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  RegisterSendCodeDto,
  ResetPasswordDto,
  TokenPairDto,
} from './auth.dto';
import { MessageSender } from '../messaging/message-sender';
import { nextStudentCode } from '../students/student-code';
import { SESSION_REPLACED, SESSION_REPLACED_REASON } from './session-replaced';
import { hashPassword, passwordProblems, verifyPassword } from './password';
import { TokenService } from './token.service';

/** Ek IP se itne galat password -> us IP ke liye account lock (doosre IPs se login chalta rahe) */
export const MAX_FAILED_LOGINS = 10;
/** Kai IPs se mila ke itne galat password (distributed attack) -> poora account lock */
export const MAX_FAILED_LOGINS_ACCOUNT = 50;
export const LOCK_MINUTES = 15;
const ipKey = (ip?: string) => createHash('sha256').update(`login-ip:${ip ?? 'unknown'}`).digest('hex');

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

const INVALID_CREDENTIALS = () =>
  ApiError.unauthenticated('Invalid login details', 'INVALID_CREDENTIALS');

/** "98765 43210" / "+91-9876543210" -> "+919876543210" (India default) */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, '');
  if (/^\d{10}$/.test(digits)) return `+91${digits}`;
  if (/^\+\d{10,15}$/.test(digits)) return digits;
  return null;
}

function identifierWhere(identifier: string): { email: string } | { phone: string } | null {
  const v = identifier.trim();
  if (v.includes('@')) return { email: v.toLowerCase() };
  const phone = normalizePhone(v);
  return phone ? { phone } : null;
}

type RefreshOutcome =
  | { kind: 'ok'; userId: string; instituteId: string; sessionId: string; raw: string }
  | { kind: 'reuse'; sessionId: string; userId: string }
  | { kind: 'replaced' }
  | { kind: 'invalid' };

const BRAND_SELECT = {
  id: true,
  code: true,
  name: true,
  brandName: true,
  logoFileId: true,
  brandColor: true,
} as const;

/** Forgot password: email par 6-digit code (action_otps table, hash hi save hota hai) */
const RESET_ACTION = 'auth.password_reset';
const VERIFY_TTL_MIN = 10;
const VERIFY_RESEND_SEC = 60;
const VERIFY_MAX_ATTEMPTS = 5;
// OTP hash: secret key ke saath (HMAC). DB leak hone par bhi 6 ank ka code brute-force nahi hota.
const RESET_TTL_MIN = 15;
const RESET_MAX_ATTEMPTS = 5;

@Injectable()
export class AuthService implements OnModuleInit {
  /** User na mile tab bhi ek hash verify karte hain - response time se pata na chale ki account hai ya nahi */
  private dummyHash = '';

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly messages: MessageSender,
  ) {}

  async onModuleInit(): Promise<void> {
    this.dummyHash = await hashPassword('timing-equaliser-not-a-real-password-1');
  }

  // ------------------------------------------------------------------ login
  async login(dto: LoginDto, meta: RequestMeta): Promise<TokenPairDto> {
    const where = identifierWhere(dto.identifier);
    const institute = await this.prisma.institute.findFirst({
      where: { slug: dto.instituteSlug, status: 'active', deletedAt: null },
      select: { id: true },
    });
    const user =
      institute && where
        ? await this.prisma.user.findFirst({
            where: { instituteId: institute.id, deletedAt: null, ...where },
            select: {
              id: true,
              instituteId: true,
              passwordHash: true,
              status: true,
              failedLoginCount: true,
              lockedUntil: true,
            },
          })
        : null;

    if (!user) {
      await verifyPassword(this.dummyHash, dto.password);
      await this.activity(null, 'failed_login', meta);
      throw INVALID_CREDENTIALS();
    }

    const now = new Date();
    const ipHash = ipKey(meta.ip);
    const ipRow = await this.prisma.loginFailure.findUnique({
      where: { userId_ipHash: { userId: user.id, ipHash } },
      select: { lockedUntil: true },
    });
    if (
      (user.lockedUntil && user.lockedUntil > now) ||
      (ipRow?.lockedUntil && ipRow.lockedUntil > now)
    ) {
      // Same response time as a normal wrong password (lock ka pata timing se na chale)
      await verifyPassword(this.dummyHash, dto.password);
      await this.activity(user.id, 'failed_login_locked', meta);
      throw INVALID_CREDENTIALS();
    }

    const ok = await verifyPassword(user.passwordHash, dto.password);
    if (!ok) {
      const lockUntil = new Date(now.getTime() + LOCK_MINUTES * 60_000);
      const row = await this.prisma.loginFailure.upsert({
        where: { userId_ipHash: { userId: user.id, ipHash } },
        create: { userId: user.id, ipHash, failures: 1 },
        update: { failures: { increment: 1 } },
        select: { failures: true },
      });
      const ipLock = row.failures >= MAX_FAILED_LOGINS;
      if (ipLock) {
        await this.prisma.loginFailure.update({
          where: { userId_ipHash: { userId: user.id, ipHash } },
          data: { failures: 0, lockedUntil: lockUntil },
        });
      }
      const failed = user.failedLoginCount + 1;
      const accountLock = failed >= MAX_FAILED_LOGINS_ACCOUNT;
      await this.prisma.user.update({
        where: { id: user.id },
        data: accountLock
          ? { failedLoginCount: 0, lockedUntil: lockUntil }
          : { failedLoginCount: failed },
      });
      await this.activity(user.id, 'failed_login', meta);
      if (ipLock || accountLock) {
        await this.audit.log({
          action: 'auth.account_locked',
          entityType: 'user',
          entityId: user.id,
          instituteId: user.instituteId,
          after: { minutes: LOCK_MINUTES, scope: accountLock ? 'account' : 'ip' },
          ip: meta.ip,
          requestId: meta.requestId,
        });
      }
      throw INVALID_CREDENTIALS();
    }

    if (user.status !== 'active') {
      await this.activity(user.id, 'failed_login_inactive', meta);
      throw INVALID_CREDENTIALS();
    }

    // Single mobile app: "Student" / "Trainer" on the login screen. The role is checked here,
    // before any session or token exists (only after the password is verified, so this does
    // not reveal whether an account exists).
    if (dto.loginAs) {
      const hasRole = await this.prisma.userRole.findFirst({
        where: { userId: user.id, instituteId: user.instituteId, role: { key: dto.loginAs } },
        select: { id: true },
      });
      if (!hasRole) {
        await this.activity(user.id, 'failed_login_wrong_type', meta);
        throw ApiError.forbidden(
          dto.loginAs === 'trainer'
            ? 'This is not a trainer account. Choose "Student" to log in.'
            : 'This is not a student account. Choose "Trainer" to log in.',
          'WRONG_ACCOUNT_TYPE',
        );
      }
    }

    const { raw, hash } = this.tokens.newRefreshToken();
    const expiresAt = new Date(now.getTime() + this.tokens.refreshTtlMs);

    const session = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
      });
      // Sirf isi IP ka hisaab saaf (doosre IP par chal raha attacker ka lock bana rahe)
      await tx.loginFailure.deleteMany({ where: { userId: user.id, ipHash } });
      let deviceId: string | null = null;
      if (dto.device) {
        const d = await tx.device.upsert({
          where: { userId_deviceUid: { userId: user.id, deviceUid: dto.device.deviceUid } },
          create: {
            userId: user.id,
            deviceUid: dto.device.deviceUid,
            platform: dto.device.platform,
            model: dto.device.model,
            lastSeenAt: now,
          },
          update: { lastSeenAt: now, model: dto.device.model },
          select: { id: true },
        });
        deviceId = d.id;
      }
      // Ek id, ek mobile: mobile app (Student/Trainer) se login par is account ke baaki
      // mobile sessions band. Admin web ke sessions (device nahi) par asar nahi.
      let replacedSessions = 0;
      if (dto.loginAs) {
        const r = await tx.authSession.updateMany({
          where: { userId: user.id, revokedAt: null, deviceId: { not: null } },
          data: { revokedAt: now, revokedReason: SESSION_REPLACED_REASON },
        });
        replacedSessions = r.count;
      }
      const s = await tx.authSession.create({
        data: {
          userId: user.id,
          deviceId,
          ip: this.safeIp(meta.ip),
          userAgent: meta.userAgent?.slice(0, 400),
          expiresAt,
        },
        select: { id: true },
      });
      await tx.refreshToken.create({ data: { sessionId: s.id, tokenHash: hash, expiresAt } });
      await this.audit.log(
        {
          action: 'auth.login',
          entityType: 'user',
          entityId: user.id,
          instituteId: user.instituteId,
          actorUserId: user.id,
          after: replacedSessions ? { sessionId: s.id, replacedSessions } : { sessionId: s.id },
          ip: meta.ip,
          requestId: meta.requestId,
        },
        tx,
      );
      return s;
    });
    await this.activity(user.id, 'login', meta);

    return this.pair(user.id, user.instituteId, session.id, raw);
  }

  // ---------------------------------------------------------------- refresh
  async refresh(rawToken: string, meta: RequestMeta): Promise<TokenPairDto> {
    const hash = this.tokens.hashRefresh(rawToken);
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx): Promise<RefreshOutcome> => {
      const token = await tx.refreshToken.findUnique({
        where: { tokenHash: hash },
        select: {
          id: true,
          usedAt: true,
          expiresAt: true,
          session: {
            select: {
              id: true,
              revokedAt: true,
              revokedReason: true,
              expiresAt: true,
              user: { select: { id: true, instituteId: true, status: true, deletedAt: true } },
            },
          },
        },
      });
      if (!token) return { kind: 'invalid' };
      const s = token.session;
      if (s.revokedAt && s.revokedReason === SESSION_REPLACED_REASON) return { kind: 'replaced' };
      if (token.usedAt) return { kind: 'reuse', sessionId: s.id, userId: s.user.id };
      if (s.revokedAt || s.expiresAt <= now || token.expiresAt <= now) return { kind: 'invalid' };
      if (s.user.status !== 'active' || s.user.deletedAt) return { kind: 'invalid' };

      // Atomic claim: do parallel refresh mein se sirf ek jeetega, doosra "reuse" maana jayega
      const claimed = await tx.refreshToken.updateMany({
        where: { id: token.id, usedAt: null },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return { kind: 'reuse', sessionId: s.id, userId: s.user.id };

      const next = this.tokens.newRefreshToken();
      const expiresAt = new Date(now.getTime() + this.tokens.refreshTtlMs);
      const created = await tx.refreshToken.create({
        data: { sessionId: s.id, tokenHash: next.hash, expiresAt },
        select: { id: true },
      });
      await tx.refreshToken.update({ where: { id: token.id }, data: { replacedById: created.id } });
      await tx.authSession.update({ where: { id: s.id }, data: { expiresAt } });
      return {
        kind: 'ok',
        userId: s.user.id,
        instituteId: s.user.instituteId,
        sessionId: s.id,
        raw: next.raw,
      };
    });

    if (outcome.kind === 'reuse') {
      // Chori ka shak: poora session band (yeh transaction ke BAHAR, taaki rollback na ho)
      await this.prisma.authSession.updateMany({
        where: { id: outcome.sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.activity(outcome.userId, 'token_reuse', meta);
      const u = await this.prisma.user.findUnique({
        where: { id: outcome.userId },
        select: { instituteId: true },
      });
      await this.audit.log({
        action: 'auth.refresh_token_reuse',
        entityType: 'auth_session',
        entityId: outcome.sessionId,
        instituteId: u?.instituteId,
        actorUserId: outcome.userId,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      throw ApiError.unauthenticated(
        'Session ended for security reasons. Please log in again.',
        'TOKEN_REUSED',
      );
    }
    if (outcome.kind === 'replaced') throw SESSION_REPLACED();
    if (outcome.kind === 'invalid') {
      throw ApiError.unauthenticated('Invalid or expired refresh token', 'INVALID_REFRESH_TOKEN');
    }
    return this.pair(outcome.userId, outcome.instituteId, outcome.sessionId, outcome.raw);
  }

  // ----------------------------------------------------------------- logout
  async logout(ctx: AccessContext, meta: RequestMeta): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { id: ctx.sessionId, userId: ctx.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.activity(ctx.userId, 'logout', meta);
    await this.audit.log({
      action: 'auth.logout',
      entityType: 'auth_session',
      entityId: ctx.sessionId,
      instituteId: ctx.instituteId,
      actorUserId: ctx.userId,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }

  async logoutAll(ctx: AccessContext, meta: RequestMeta): Promise<number> {
    const r = await this.prisma.authSession.updateMany({
      where: { userId: ctx.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.activity(ctx.userId, 'logout_all', meta);
    await this.audit.log({
      action: 'auth.logout_all',
      entityType: 'user',
      entityId: ctx.userId,
      instituteId: ctx.instituteId,
      actorUserId: ctx.userId,
      after: { sessionsRevoked: r.count },
      ip: meta.ip,
      requestId: meta.requestId,
    });
    return r.count;
  }

  // --------------------------------------------------------------------- me
  async me(ctx: AccessContext) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: {
        id: true,
        email: true,
        phone: true,
        status: true,
        lastLoginAt: true,
        institute: { select: { id: true, name: true, slug: true } },
        roles: {
          select: {
            role: { select: { key: true, name: true } },
            branch: { select: BRAND_SELECT },
          },
        },
        studentProfile: { select: { fullName: true, homeBranch: { select: BRAND_SELECT } } },
        staffProfile: { select: { fullName: true } },
      },
    });
    // Ek hi branch wala user (Branch Admin / trainer / accountant) ya student (home branch):
    // us branch ki branding. Super Admin ko institute ka hi naam.
    const isSA = user.roles.some((r) => r.role.key === 'super_admin');
    const branches = [
      ...new Map(user.roles.filter((r) => r.branch).map((r) => [r.branch!.id, r.branch!])).values(),
    ];
    const own = isSA
      ? null
      : branches.length === 1
        ? branches[0]
        : branches.length === 0
          ? (user.studentProfile?.homeBranch ?? null)
          : null;
    const branding =
      own && (own.brandName || own.logoFileId || own.brandColor)
        ? {
            name: own.brandName ?? user.institute.name,
            logoFileId: own.logoFileId,
            color: own.brandColor,
          }
        : null;
    return {
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        fullName: user.staffProfile?.fullName ?? user.studentProfile?.fullName ?? null,
        status: user.status,
        lastLoginAt: user.lastLoginAt,
      },
      institute: user.institute,
      roles: user.roles.map((ur) => ({
        key: ur.role.key,
        name: ur.role.name,
        branch: ur.branch && { id: ur.branch.id, code: ur.branch.code, name: ur.branch.name },
      })),
      branding,
      branchScope: ctx.branchScope === 'all' ? 'all' : ctx.branchScope,
      permissions: [...ctx.permissions].sort(),
    };
  }

  // -------------------------------------------------------- change password
  async changePassword(
    ctx: AccessContext,
    dto: ChangePasswordDto,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { passwordHash: true },
    });
    if (!(await verifyPassword(user.passwordHash, dto.currentPassword))) {
      throw ApiError.unprocessable('INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    }
    const problems = passwordProblems(dto.newPassword);
    if (problems.length)
      throw ApiError.unprocessable('WEAK_PASSWORD', 'Password is too weak', problems);
    if (dto.newPassword === dto.currentPassword) {
      throw ApiError.unprocessable('WEAK_PASSWORD', 'New password must be different');
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: ctx.userId }, data: { passwordHash } });
      // Baaki saare devices band (current session chalta rahega)
      await tx.authSession.updateMany({
        where: { userId: ctx.userId, revokedAt: null, id: { not: ctx.sessionId } },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: ctx.userId,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          ip: meta.ip,
          requestId: meta.requestId,
        },
        tx,
      );
    });
  }

  // ----------------------------------------------------- email verification
  /** Email OTP is required for self-registration once the server can send email (SMTP) */
  get emailVerificationRequired(): boolean {
    return this.messages.canSend('email');
  }

  async sendRegisterCode(dto: RegisterSendCodeDto, meta: RequestMeta) {
    if (!this.emailVerificationRequired) {
      throw new ApiError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'EMAIL_NOT_CONFIGURED',
        'Email verification is not set up yet',
      );
    }
    const email = dto.email.trim().toLowerCase();
    const institute = await this.prisma.institute.findFirst({
      where: { slug: dto.instituteSlug, status: 'active', deletedAt: null },
      select: { id: true },
    });
    if (!institute) throw ApiError.notFound('Institute not found');
    const taken = await this.prisma.user.count({
      where: { instituteId: institute.id, email, deletedAt: null },
    });
    if (taken) {
      throw ApiError.conflict(
        'ACCOUNT_EXISTS',
        'An account with this email already exists. Log in or reset your password.',
      );
    }
    const now = Date.now();
    const recent = await this.prisma.emailVerification.findFirst({
      where: {
        instituteId: institute.id,
        email,
        createdAt: { gt: new Date(now - VERIFY_RESEND_SEC * 1000) },
      },
      select: { id: true },
    });
    if (recent) {
      throw new ApiError(
        HttpStatus.TOO_MANY_REQUESTS,
        'CODE_RECENTLY_SENT',
        `A code was just sent. Please wait ${VERIFY_RESEND_SEC} seconds before asking again.`,
      );
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.$transaction([
      this.prisma.emailVerification.updateMany({
        where: { instituteId: institute.id, email, consumedAt: null },
        data: { consumedAt: new Date(now) },
      }),
      this.prisma.emailVerification.create({
        data: {
          instituteId: institute.id,
          email,
          codeHash: this.tokens.codeHash(`email_verify:${institute.id}:${email}:${code}`),
          expiresAt: new Date(now + VERIFY_TTL_MIN * 60_000),
        },
      }),
    ]);
    await this.messages.send({
      channel: 'email',
      to: email,
      template: 'email_verification',
      vars: { code, expiresInMinutes: String(VERIFY_TTL_MIN) },
    });
    await this.audit.log({
      action: 'auth.email_code_sent',
      entityType: 'institute',
      entityId: institute.id,
      instituteId: institute.id,
      ip: meta.ip,
      requestId: meta.requestId,
    });
    return { sent: true, expiresInMinutes: VERIFY_TTL_MIN, resendAfterSeconds: VERIFY_RESEND_SEC };
  }

  /** Checks the code (counts wrong tries). Returns the row id to consume with the new user. */
  private async checkRegisterCode(instituteId: string, email: string, code?: string) {
    if (!code) {
      throw ApiError.unprocessable(
        'EMAIL_CODE_REQUIRED',
        'Enter the 6-digit code sent to your email',
      );
    }
    const row = await this.prisma.emailVerification.findFirst({
      where: { instituteId, email, consumedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, codeHash: true, attempts: true },
    });
    const invalid = (msg: string) => ApiError.unprocessable('INVALID_EMAIL_CODE', msg);
    if (!row) throw invalid('The code has expired. Ask for a new code.');
    if (row.attempts >= VERIFY_MAX_ATTEMPTS) {
      throw invalid('Too many wrong tries. Ask for a new code.');
    }
    const given = Buffer.from(this.tokens.codeHash(`email_verify:${instituteId}:${email}:${code}`), 'utf8');
    if (!timingSafeEqual(given, Buffer.from(row.codeHash, 'utf8'))) {
      await this.prisma.emailVerification.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
      });
      throw invalid('Wrong code. Check the email and try again.');
    }
    return row.id;
  }

  // --------------------------------------------------------------- register
  /** Student khud register (docs/07). Student ID / branch admission ke waqt admin dega. */
  async register(
    dto: RegisterDto,
    meta: RequestMeta,
  ): Promise<{ userId: string; studentCode: string | null }> {
    if (!dto.email && !dto.phone) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Email or phone is required');
    }
    const phone = dto.phone ? normalizePhone(dto.phone) : null;
    if (dto.phone && !phone) {
      throw new ApiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', 'Invalid phone number');
    }
    const problems = passwordProblems(dto.password);
    if (problems.length)
      throw ApiError.unprocessable('WEAK_PASSWORD', 'Password is too weak', problems);

    const institute = await this.prisma.institute.findFirst({
      where: { slug: dto.instituteSlug, status: 'active', deletedAt: null },
      select: { id: true },
    });
    if (!institute) throw ApiError.notFound('Institute not found');
    const role = await this.prisma.role.findFirst({ where: { instituteId: null, key: 'student' } });
    if (!role) throw new Error('student role missing - run seed');

    // Profile fields: fullName + branchId must come together
    const withProfile = Boolean(dto.fullName || dto.branchId);
    if (withProfile && !(dto.fullName && dto.branchId)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'fullName and branchId are required together',
      );
    }
    if (!withProfile && (dto.guardian || dto.address || dto.dob || dto.gender)) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'fullName and branchId are required for profile details',
      );
    }
    const branch = dto.branchId
      ? await this.prisma.branch.findFirst({
          where: { id: dto.branchId, instituteId: institute.id, isActive: true, deletedAt: null },
          select: { id: true, code: true },
        })
      : null;
    if (dto.branchId && !branch) throw ApiError.notFound('Branch not found');
    const email = dto.email?.trim().toLowerCase() ?? null;
    let verificationId: string | null = null;
    if (this.emailVerificationRequired) {
      if (!email) {
        throw new ApiError(HttpStatus.BAD_REQUEST, 'EMAIL_REQUIRED', 'Email is required');
      }
      verificationId = await this.checkRegisterCode(institute.id, email, dto.emailCode);
    }
    const guardianPhone = dto.guardian ? normalizePhone(dto.guardian.phone) : null;
    if (dto.guardian && !guardianPhone) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Invalid guardian phone number',
      );
    }
    if (dto.dob && new Date(dto.dob) > new Date()) {
      throw new ApiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        'Date of birth cannot be in the future',
      );
    }

    const passwordHash = await hashPassword(dto.password);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        if (verificationId) {
          const used = await tx.emailVerification.updateMany({
            where: { id: verificationId, consumedAt: null },
            data: { consumedAt: new Date() },
          });
          if (used.count !== 1) {
            throw ApiError.unprocessable(
              'INVALID_EMAIL_CODE',
              'The code was already used. Ask for a new code.',
            );
          }
        }
        const u = await tx.user.create({
          data: {
            instituteId: institute.id,
            email,
            emailVerifiedAt: verificationId ? new Date() : null,
            phone,
            passwordHash,
            status: 'active',
          },
          select: { id: true },
        });
        await tx.userRole.create({
          data: { instituteId: institute.id, userId: u.id, roleId: role.id, branchId: null },
        });
        let studentCode: string | null = null;
        if (branch && dto.fullName) {
          studentCode = await nextStudentCode(tx, branch.id, branch.code);
          await tx.studentProfile.create({
            data: {
              userId: u.id,
              instituteId: institute.id,
              homeBranchId: branch.id,
              studentCode,
              fullName: dto.fullName.trim(),
              dob: dto.dob ? new Date(dto.dob) : null,
              gender: dto.gender ?? null,
              address: dto.address?.trim() || null,
            },
          });
          if (dto.guardian && guardianPhone) {
            await tx.studentGuardian.create({
              data: {
                studentId: u.id,
                name: dto.guardian.name.trim(),
                phone: guardianPhone,
                relation: dto.guardian.relation,
                isPrimary: true,
              },
            });
          }
        }
        await this.audit.log(
          {
            action: 'auth.register',
            entityType: 'user',
            entityId: u.id,
            instituteId: institute.id,
            branchId: branch?.id ?? null,
            actorUserId: u.id,
            after: { role: 'student', via: 'self_registration', studentCode },
            ip: meta.ip,
            requestId: meta.requestId,
          },
          tx,
        );
        return { id: u.id, studentCode };
      });
      return { userId: user.id, studentCode: user.studentCode };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('ACCOUNT_EXISTS', 'An account with these details already exists');
      }
      throw e;
    }
  }

  // ---------------------------------------------------------- forgot password
  /**
   * Foundation only: response hamesha ek jaisa (account hai ya nahi, pata nahi chalta).
   * SMS/email delivery + reset token baad mein (free provider milne par, docs/07).
   */
  /** SMS/email provider juda hai? Nahi toh app student ko branch office bhejti hai. */
  get canSendResetCodes(): boolean {
    return this.messages.enabled;
  }

  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta): Promise<void> {
    const where = identifierWhere(dto.identifier);
    const institute = await this.prisma.institute.findFirst({
      where: { slug: dto.instituteSlug, status: 'active', deletedAt: null },
      select: { id: true },
    });
    if (!institute || !where) return;
    const user = await this.prisma.user.findFirst({
      where: { instituteId: institute.id, deletedAt: null, ...where },
      select: { id: true, email: true, phone: true, status: true, passwordHash: true },
    });
    if (!user) return;
    await this.audit.log({
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      instituteId: institute.id,
      ip: meta.ip,
      requestId: meta.requestId,
    });
    // Blocked user ko reset code nahi (response phir bhi same - pata na chale)
    if (user.status !== 'active') return;
    await this.sendResetCode(user, institute.id, dto.instituteSlug);
  }

  /**
   * Code + token banakar user ke apne email par (email na ho toh phone/SMS, agar provider ho).
   * Mobile se maanga ho tab bhi email par hi jaata hai (account ka registered contact).
   */
  private async sendResetCode(
    user: { id: string; email: string | null; phone: string | null; passwordHash: string },
    instituteId: string,
    instituteSlug: string,
  ): Promise<'email' | 'sms' | null> {
    const channel = user.email ? 'email' : 'sms';
    const to = (channel === 'email' ? user.email : user.phone) ?? '';
    if (!to || !this.messages.canSend(channel)) return null;
    const token = await this.tokens.signReset(user.id, instituteId, user.passwordHash);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = Date.now();
    await this.prisma.$transaction([
      // Purane code band, sirf naya chale
      this.prisma.actionOtp.updateMany({
        where: { userId: user.id, action: RESET_ACTION, consumedAt: null },
        data: { consumedAt: new Date(now) },
      }),
      this.prisma.actionOtp.create({
        data: {
          instituteId,
          userId: user.id,
          action: RESET_ACTION,
          targetId: user.id,
          codeHash: this.tokens.codeHash(`${RESET_ACTION}:${user.id}:${code}`),
          expiresAt: new Date(now + RESET_TTL_MIN * 60_000),
        },
      }),
    ]);
    await this.messages.send({
      channel,
      to,
      template: 'password_reset',
      vars: { code, token, instituteSlug, expiresInMinutes: String(RESET_TTL_MIN) },
    });
    return channel;
  }

  /** Token se naya password. Ek baar hi chalta hai; saare sessions band; lock hat jaata hai. */
  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta): Promise<void> {
    const problems = passwordProblems(dto.newPassword);
    if (problems.length) {
      throw ApiError.unprocessable('WEAK_PASSWORD', 'Password is too weak', problems);
    }
    if (dto.code) return this.resetWithCode(dto, meta);
    const invalid = () =>
      ApiError.unprocessable('INVALID_RESET_TOKEN', 'This reset link is invalid or has expired');
    let claims: { sub: string; inst: string; fp: string };
    try {
      claims = await this.tokens.verifyReset(dto.token ?? '');
    } catch {
      throw invalid();
    }
    const user = await this.prisma.user.findFirst({
      where: { id: claims.sub, instituteId: claims.inst, deletedAt: null, status: 'active' },
      select: { id: true, passwordHash: true },
    });
    if (!user || this.tokens.passwordFingerprint(user.passwordHash) !== claims.fp) {
      throw invalid();
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      // passwordHash bhi match karo: do reset ek saath aaye toh sirf ek jeete
      const r = await tx.user.updateMany({
        where: { id: user.id, passwordHash: user.passwordHash },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      if (r.count !== 1) throw invalid();
      await tx.loginFailure.deleteMany({ where: { userId: user.id } });
      await tx.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: user.id,
          instituteId: claims.inst,
          actorUserId: user.id,
          ip: meta.ip,
          requestId: meta.requestId,
        },
        tx,
      );
    });
  }

  /** Email par aaya 6-digit code: galat try gine jaate hain, 5 ke baad naya code maangna hoga */
  private async resetWithCode(dto: ResetPasswordDto, meta: RequestMeta): Promise<void> {
    const invalid = () =>
      ApiError.unprocessable(
        'INVALID_RESET_CODE',
        'This code is wrong or has expired. Ask for a new code.',
      );
    const where = identifierWhere(dto.identifier ?? '');
    const institute = await this.prisma.institute.findFirst({
      where: { slug: dto.instituteSlug, status: 'active', deletedAt: null },
      select: { id: true },
    });
    if (!institute || !where) throw invalid();
    const user = await this.prisma.user.findFirst({
      where: { instituteId: institute.id, deletedAt: null, status: 'active', ...where },
      select: { id: true, passwordHash: true },
    });
    if (!user) throw invalid();
    const row = await this.prisma.actionOtp.findFirst({
      where: { userId: user.id, action: RESET_ACTION, targetId: user.id, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!row || row.expiresAt.getTime() < Date.now()) throw invalid();
    if (row.attempts >= RESET_MAX_ATTEMPTS) {
      throw ApiError.unprocessable('OTP_LOCKED', 'Too many wrong tries. Ask for a new code.');
    }
    const ok = timingSafeEqual(
      Buffer.from(row.codeHash, 'hex'),
      Buffer.from(this.tokens.codeHash(`${RESET_ACTION}:${user.id}:${dto.code ?? ''}`), 'hex'),
    );
    if (!ok) {
      const upd = await this.prisma.actionOtp.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      const left = RESET_MAX_ATTEMPTS - upd.attempts;
      throw ApiError.unprocessable(
        'INVALID_RESET_CODE',
        left > 0
          ? `Wrong code. ${left} ${left === 1 ? 'try' : 'tries'} left`
          : 'Too many wrong tries. Ask for a new code.',
      );
    }
    const passwordHash = await hashPassword(dto.newPassword);
    await this.prisma.$transaction(async (tx) => {
      // Code ek hi baar: do request saath aayein toh ek hi jeete
      const used = await tx.actionOtp.updateMany({
        where: { id: row.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (used.count !== 1) throw invalid();
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.loginFailure.deleteMany({ where: { userId: user.id } });
      await tx.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: user.id,
          instituteId: institute.id,
          actorUserId: user.id,
          ip: meta.ip,
          requestId: meta.requestId,
          after: { via: 'email_code' },
        },
        tx,
      );
    });
  }

  /**
   * Admin ke kehne par reset link bhejna (password admin ko kabhi nahi dikhta).
   * Link user ke apne email / phone par jaata hai; admin ko sirf channel pata chalta hai.
   */
  async sendResetLinkFor(
    actor: AccessContext,
    userId: string,
    requestId?: string,
  ): Promise<{ channel: 'email' | 'sms' }> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, instituteId: actor.instituteId, deletedAt: null },
      select: {
        id: true,
        email: true,
        phone: true,
        status: true,
        passwordHash: true,
        institute: { select: { slug: true } },
      },
    });
    if (!user) throw ApiError.notFound('User not found');
    if (user.status !== 'active') {
      throw ApiError.unprocessable('USER_NOT_ACTIVE', 'Only active accounts can get a reset link');
    }
    if (!this.messages.enabled) {
      throw ApiError.unprocessable(
        'MESSAGING_DISABLED',
        'No SMS/email provider is configured, so a reset link cannot be sent',
      );
    }
    const channel = await this.sendResetCode(user, actor.instituteId, user.institute.slug);
    if (!channel) {
      throw ApiError.unprocessable(
        'NO_EMAIL',
        'This account has no email address, so a reset code cannot be sent. Add an email or reset the password here.',
      );
    }
    await this.audit.log({
      action: 'auth.password_reset_sent_by_admin',
      entityType: 'user',
      entityId: user.id,
      instituteId: actor.instituteId,
      actorUserId: actor.userId,
      after: { channel },
      requestId,
    });
    return { channel };
  }

  // --------------------------------------------------------------- sessions
  async listSessions(ctx: AccessContext) {
    const rows = await this.prisma.authSession.findMany({
      where: { userId: ctx.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: {
        id: true,
        ip: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
        device: { select: { platform: true, model: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((r) => ({ ...r, current: r.id === ctx.sessionId }));
  }

  async revokeSession(ctx: AccessContext, sessionId: string, meta: RequestMeta): Promise<void> {
    const r = await this.prisma.authSession.updateMany({
      where: { id: sessionId, userId: ctx.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (r.count === 0) throw ApiError.notFound('Session not found');
    await this.audit.log({
      action: 'auth.session_revoked',
      entityType: 'auth_session',
      entityId: sessionId,
      instituteId: ctx.instituteId,
      actorUserId: ctx.userId,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }

  // ---------------------------------------------------------------- helpers
  private async pair(
    userId: string,
    instituteId: string,
    sessionId: string,
    raw: string,
  ): Promise<TokenPairDto> {
    return {
      accessToken: await this.tokens.signAccess(userId, instituteId, sessionId),
      refreshToken: raw,
      tokenType: 'Bearer',
      expiresIn: Math.floor(this.tokens.accessTtlMs / 1000),
    };
  }

  private safeIp(ip?: string): string | null {
    if (!ip) return null;
    const v = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
    return /^[0-9a-fA-F:.]{2,45}$/.test(v) ? v : null;
  }

  private async activity(userId: string | null, event: string, meta: RequestMeta): Promise<void> {
    await this.prisma.activityLog.create({
      data: { userId, event, ip: this.safeIp(meta.ip), userAgent: meta.userAgent?.slice(0, 400) },
    });
  }
}
