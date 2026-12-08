import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AccessContext } from '../../access/access-context';
import { assertBranchInScope, branchIdsWhere } from '../../access/scope';
import { AuditService } from '../../audit/audit.service';
import { ApiError } from '../../common/api-error';
import type { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { Prisma } from '../../generated/prisma/client';
import { SecretBox } from '../crypto/secret-box';
import type {
  CreateGatewayAccountDto,
  DisableGatewayAccountDto,
  GatewayAccountQueryDto,
  UpdateGatewayAccountDto,
} from './gateway-accounts.dto';
import { type CredentialCheck, RazorpayClient } from './razorpay.client';

/** Activate se pehle verification itni purani se zyada na ho */
const VERIFY_FRESH_MS = 24 * 3600_000;
/** Webhook secret badalne ke baad purana kitni der valid rahe (Razorpay retries) */
const PREV_WEBHOOK_SECRET_MS = 24 * 3600_000;

const SELECT = {
  id: true,
  instituteId: true,
  provider: true,
  integrationType: true,
  env: true,
  displayName: true,
  merchantRef: true,
  keyId: true,
  webhookSecretEnc: true,
  prevWebhookSecretUntil: true,
  secretsUpdatedAt: true,
  status: true,
  lastVerifiedAt: true,
  lastVerifyError: true,
  activatedAt: true,
  disabledAt: true,
  disabledReason: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, code: true, name: true } },
  createdBy: { select: { id: true, email: true } },
  updatedBy: { select: { id: true, email: true } },
} satisfies Prisma.PaymentGatewayAccountSelect;

type Row = Prisma.PaymentGatewayAccountGetPayload<{ select: typeof SELECT }>;

/** Secret kabhi bahar nahi jaata: sirf "set hai ya nahi" */
function view(r: Row, publicApiUrl?: string) {
  const { webhookSecretEnc, instituteId: _i, ...rest } = r;
  const webhookPath = `/api/v1/finance/webhooks/razorpay/${r.id}`;
  return {
    ...rest,
    keySecretSet: true,
    webhookSecretSet: webhookSecretEnc !== null,
    webhookPath,
    webhookUrl: publicApiUrl ? `${publicApiUrl}${webhookPath}` : null,
    paymentsReady: r.status === 'active',
  };
}

export const secretAad = (
  a: { instituteId: string; branchId: string; env: string },
  field: 'key_secret' | 'webhook_secret',
) => `${a.instituteId}:${a.branchId}:${a.env}:${field}`;

function envOfKey(keyId: string): 'test' | 'live' {
  return keyId.startsWith('rzp_live_') ? 'live' : 'test';
}

/**
 * Branch-wise Razorpay accounts (Option A: har branch ka apna merchant account).
 * - BA sirf apni branch; SA saari branches. Live activation sirf SA + PAYMENTS_LIVE_ENABLED.
 * - Account delete nahi hota (DB trigger); disable hota hai, reason ke saath.
 * - Har change audit log mein (secret values kabhi nahi).
 */
@Injectable()
export class GatewayAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly razorpay: RazorpayClient,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async list(ctx: AccessContext, q: GatewayAccountQueryDto) {
    if (q.branchId) await this.scopedBranch(ctx, q.branchId);
    const rows = await this.prisma.paymentGatewayAccount.findMany({
      where: {
        instituteId: ctx.instituteId,
        branchId: q.branchId ?? branchIdsWhere(ctx),
        ...(q.status ? { status: q.status } : {}),
      },
      select: SELECT,
      orderBy: [{ branchId: 'asc' }, { createdAt: 'desc' }],
    });
    return { data: rows.map((r) => this.view(r)) };
  }

  async get(ctx: AccessContext, id: string) {
    return this.view(await this.findScoped(ctx, id));
  }

  async create(ctx: AccessContext, dto: CreateGatewayAccountDto, rid?: string) {
    const branch = await this.scopedBranch(ctx, dto.branchId);
    if (envOfKey(dto.keyId) !== dto.env) {
      throw ApiError.unprocessable('KEY_ENV_MISMATCH', `Key ID does not belong to ${dto.env} mode`);
    }
    if (dto.env === 'live') this.assertCanUseLive(ctx);
    const aadBase = { instituteId: ctx.instituteId, branchId: branch.id, env: dto.env };
    const keySecretEnc = this.box.encrypt(dto.keySecret, secretAad(aadBase, 'key_secret'));
    const webhookSecretEnc = dto.webhookSecret
      ? this.box.encrypt(dto.webhookSecret, secretAad(aadBase, 'webhook_secret'))
      : null;

    const id = await this.uniqueGuard(() =>
      this.prisma.$transaction(async (tx) => {
        const a = await tx.paymentGatewayAccount.create({
          data: {
            instituteId: ctx.instituteId,
            branchId: branch.id,
            provider: 'razorpay',
            integrationType: 'direct_keys',
            env: dto.env,
            keyId: dto.keyId,
            keySecretEnc,
            webhookSecretEnc,
            displayName: dto.displayName ?? null,
            merchantRef: dto.merchantRef ?? null,
            createdById: ctx.userId,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            action: 'gateway_account.created',
            entityType: 'payment_gateway_account',
            entityId: a.id,
            instituteId: ctx.instituteId,
            branchId: branch.id,
            actorUserId: ctx.userId,
            after: {
              provider: 'razorpay',
              env: dto.env,
              keyId: dto.keyId,
              webhookConfigured: webhookSecretEnc !== null,
            },
            requestId: rid,
          },
          tx,
        );
        return a.id;
      }),
    );
    return this.view(await this.findScoped(ctx, id));
  }

  /** Credential rotation / details edit. Nayi keys save hone se PEHLE Razorpay se verify hoti hain. */
  async update(ctx: AccessContext, id: string, dto: UpdateGatewayAccountDto, rid?: string) {
    const acc = await this.findScoped(ctx, id);
    if (acc.status === 'disabled') {
      throw ApiError.conflict('GATEWAY_ACCOUNT_DISABLED', 'This gateway account is disabled');
    }
    if (acc.env === 'live') this.assertCanUseLive(ctx);
    if (dto.keyId !== undefined && dto.keySecret === undefined) {
      throw ApiError.unprocessable(
        'KEY_SECRET_REQUIRED',
        'Send the Key Secret together with a new Key ID',
      );
    }
    const newKeyId = dto.keyId ?? acc.keyId;
    if (envOfKey(newKeyId) !== acc.env) {
      throw ApiError.unprocessable('KEY_ENV_MISMATCH', `Key ID does not belong to ${acc.env} mode`);
    }
    const aadBase = { instituteId: ctx.instituteId, branchId: acc.branch.id, env: acc.env };
    const data: Prisma.PaymentGatewayAccountUpdateInput = {
      updatedBy: { connect: { id: ctx.userId } },
    };
    const changed: string[] = [];
    const now = new Date();

    if (dto.keySecret !== undefined) {
      const check = await this.razorpay.checkCredentials(newKeyId, dto.keySecret);
      if (!check.ok) throw this.checkError(check);
      data.keyId = newKeyId;
      data.keySecretEnc = this.box.encrypt(dto.keySecret, secretAad(aadBase, 'key_secret'));
      data.lastVerifiedAt = now;
      data.lastVerifyError = null;
      if (acc.status === 'draft' || acc.status === 'error') data.status = 'verified';
      data.secretsUpdatedAt = now;
      changed.push(newKeyId !== acc.keyId ? 'key_id' : 'key_secret');
      if (newKeyId !== acc.keyId) changed.push('key_secret');
    }
    if (dto.webhookSecret !== undefined) {
      const raw = await this.prisma.paymentGatewayAccount.findUniqueOrThrow({
        where: { id },
        select: { webhookSecretEnc: true },
      });
      data.webhookSecretEnc = this.box.encrypt(
        dto.webhookSecret,
        secretAad(aadBase, 'webhook_secret'),
      );
      data.prevWebhookSecretEnc = raw.webhookSecretEnc;
      data.prevWebhookSecretUntil = raw.webhookSecretEnc
        ? new Date(now.getTime() + PREV_WEBHOOK_SECRET_MS)
        : null;
      data.secretsUpdatedAt = now;
      changed.push('webhook_secret');
    }
    if (dto.displayName !== undefined) {
      data.displayName = dto.displayName;
      changed.push('display_name');
    }
    if (dto.merchantRef !== undefined) {
      data.merchantRef = dto.merchantRef;
      changed.push('merchant_ref');
    }
    if (changed.length === 0) {
      throw ApiError.unprocessable('NOTHING_TO_UPDATE', 'No changes were sent');
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const cur = await tx.paymentGatewayAccount.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (cur.status === 'disabled') {
        throw ApiError.conflict('GATEWAY_ACCOUNT_DISABLED', 'This gateway account is disabled');
      }
      await tx.paymentGatewayAccount.update({ where: { id }, data });
      await this.audit.log(
        {
          action: 'gateway_account.updated',
          entityType: 'payment_gateway_account',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branch.id,
          actorUserId: ctx.userId,
          before: { keyId: acc.keyId, status: acc.status },
          after: { fields: changed, keyId: newKeyId, reason: dto.reason },
          requestId: rid,
        },
        tx,
      );
    });
    return this.view(await this.findScoped(ctx, id));
  }

  /** "Test connection": Razorpay se harmless read call. */
  async verify(ctx: AccessContext, id: string, rid?: string) {
    const acc = await this.findScoped(ctx, id);
    if (acc.status === 'disabled') {
      throw ApiError.conflict('GATEWAY_ACCOUNT_DISABLED', 'This gateway account is disabled');
    }
    const secret = await this.keySecret(ctx.instituteId, id);
    const check = await this.razorpay.checkCredentials(acc.keyId, secret);
    const now = new Date();

    if (!check.ok && check.reason !== 'invalid_credentials') {
      // Network / Razorpay side problem: status nahi badalte (chalta hua account band na ho)
      await this.prisma.paymentGatewayAccount.update({
        where: { id },
        data: { lastVerifyError: this.checkMessage(check) },
      });
      await this.auditVerify(ctx, acc, false, this.checkMessage(check), rid);
      throw this.checkError(check);
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const cur = await tx.paymentGatewayAccount.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (cur.status === 'disabled') {
        throw ApiError.conflict('GATEWAY_ACCOUNT_DISABLED', 'This gateway account is disabled');
      }
      await tx.paymentGatewayAccount.update({
        where: { id },
        data: check.ok
          ? {
              lastVerifiedAt: now,
              lastVerifyError: null,
              status: cur.status === 'active' ? 'active' : 'verified',
            }
          : // Keys galat: active ho toh bhi 'error' - galat account par payment nahi banega
            { status: 'error', lastVerifyError: this.checkMessage(check), activatedAt: null },
      });
    });
    await this.auditVerify(ctx, acc, check.ok, check.ok ? null : this.checkMessage(check), rid);
    if (!check.ok) throw this.checkError(check);
    return this.view(await this.findScoped(ctx, id));
  }

  async activate(ctx: AccessContext, id: string, rid?: string) {
    const acc = await this.findScoped(ctx, id);
    if (acc.env === 'live') this.assertCanUseLive(ctx);
    await this.uniqueGuard(() =>
      this.prisma.$transaction(async (tx) => {
        await this.lock(tx, id);
        const cur = await tx.paymentGatewayAccount.findUniqueOrThrow({
          where: { id },
          select: { status: true, lastVerifiedAt: true, webhookSecretEnc: true },
        });
        if (cur.status === 'active') return;
        if (cur.status !== 'verified') {
          throw ApiError.conflict(
            'GATEWAY_NOT_VERIFIED',
            'Test the connection successfully before activating',
          );
        }
        if (!cur.lastVerifiedAt || Date.now() - cur.lastVerifiedAt.getTime() > VERIFY_FRESH_MS) {
          throw ApiError.conflict(
            'GATEWAY_VERIFICATION_STALE',
            'The last successful connection test is older than 24 hours. Test the connection again.',
          );
        }
        // Test keys: webhook optional (verify + "Check status" kaafi). Live: webhook zaroori,
        // taaki app band hone par bhi kata hua paisa kabhi miss na ho.
        if (!cur.webhookSecretEnc && acc.env === 'live') {
          throw ApiError.unprocessable(
            'WEBHOOK_SECRET_REQUIRED',
            'Add the webhook secret before activating live online payments',
          );
        }
        const other = await tx.paymentGatewayAccount.findFirst({
          where: {
            branchId: acc.branch.id,
            provider: acc.provider,
            status: 'active',
            id: { not: id },
          },
          select: { id: true },
        });
        if (other) {
          throw ApiError.conflict(
            'GATEWAY_ALREADY_ACTIVE',
            'This branch already has an active payment account. Disable it first.',
          );
        }
        await tx.paymentGatewayAccount.update({
          where: { id },
          data: { status: 'active', activatedAt: new Date(), updatedById: ctx.userId },
        });
        await this.audit.log(
          {
            action: 'gateway_account.activated',
            entityType: 'payment_gateway_account',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId: acc.branch.id,
            actorUserId: ctx.userId,
            after: { env: acc.env, keyId: acc.keyId },
            requestId: rid,
          },
          tx,
        );
      }),
    );
    return this.view(await this.findScoped(ctx, id));
  }

  async disable(ctx: AccessContext, id: string, dto: DisableGatewayAccountDto, rid?: string) {
    const acc = await this.findScoped(ctx, id);
    if (acc.env === 'live') this.assertCanUseLive(ctx);
    await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, id);
      const cur = await tx.paymentGatewayAccount.findUniqueOrThrow({
        where: { id },
        select: { status: true },
      });
      if (cur.status === 'disabled') {
        throw ApiError.conflict(
          'GATEWAY_ACCOUNT_DISABLED',
          'This gateway account is already disabled',
        );
      }
      await tx.paymentGatewayAccount.update({
        where: { id },
        data: {
          status: 'disabled',
          disabledAt: new Date(),
          disabledReason: dto.reason,
          updatedById: ctx.userId,
        },
      });
      await this.audit.log(
        {
          action: 'gateway_account.disabled',
          entityType: 'payment_gateway_account',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: acc.branch.id,
          actorUserId: ctx.userId,
          before: { status: cur.status },
          after: { reason: dto.reason },
          requestId: rid,
        },
        tx,
      );
    });
    return this.view(await this.findScoped(ctx, id));
  }

  // ------------------------------------------------ internal (online payments, M2)

  /**
   * Branch ka chalu account jis par online payment banega. Branch hamesha fee account se aati hai,
   * client se kabhi nahi. Live account sirf PAYMENTS_LIVE_ENABLED=true par.
   */
  async activeForBranch(instituteId: string, branchId: string) {
    const envs: ('test' | 'live')[] = this.config.get('PAYMENTS_LIVE_ENABLED', { infer: true })
      ? ['test', 'live']
      : ['test'];
    return this.prisma.paymentGatewayAccount.findFirst({
      where: { instituteId, branchId, provider: 'razorpay', status: 'active', env: { in: envs } },
      // secretsUpdatedAt: keys badli toh purane (dusri key ke) orders dobara use na hon
      select: { id: true, env: true, keyId: true, secretsUpdatedAt: true },
    });
  }

  /** Server-side Razorpay calls ke liye keys (disabled account bhi: purane orders reconcile hon) */
  async credentials(id: string): Promise<{ keyId: string; keySecret: string }> {
    const r = await this.prisma.paymentGatewayAccount.findUniqueOrThrow({
      where: { id },
      select: { instituteId: true, branchId: true, env: true, keyId: true, keySecretEnc: true },
    });
    return {
      keyId: r.keyId,
      keySecret: this.box.decrypt(r.keySecretEnc, secretAad(r, 'key_secret')),
    };
  }

  /** Webhook verify ke liye valid secrets: current + (rotation window mein) purana */
  async webhookSecrets(id: string): Promise<string[] | null> {
    const r = await this.prisma.paymentGatewayAccount.findUnique({
      where: { id },
      select: {
        instituteId: true,
        branchId: true,
        env: true,
        webhookSecretEnc: true,
        prevWebhookSecretEnc: true,
        prevWebhookSecretUntil: true,
      },
    });
    if (!r) return null;
    const out: string[] = [];
    const aad = secretAad(r, 'webhook_secret');
    if (r.webhookSecretEnc) out.push(this.box.decrypt(r.webhookSecretEnc, aad));
    if (
      r.prevWebhookSecretEnc &&
      r.prevWebhookSecretUntil &&
      r.prevWebhookSecretUntil.getTime() > Date.now()
    ) {
      out.push(this.box.decrypt(r.prevWebhookSecretEnc, aad));
    }
    return out;
  }

  // ------------------------------------------------------------------ helpers

  private view(r: Row) {
    return view(r, this.config.get('PUBLIC_API_URL', { infer: true }));
  }

  private assertCanUseLive(ctx: AccessContext) {
    if (!ctx.permissions.has('finance.gateway.live')) {
      throw ApiError.forbidden('Only a Super Admin can manage live payment accounts');
    }
    if (!this.config.get('PAYMENTS_LIVE_ENABLED', { infer: true })) {
      throw ApiError.unprocessable(
        'LIVE_PAYMENTS_DISABLED',
        'Live payments are turned off on this server. Use test mode.',
      );
    }
  }

  private async scopedBranch(ctx: AccessContext, branchId: string) {
    const b = await this.prisma.branch.findFirst({
      where: { id: branchId, deletedAt: null },
      select: { id: true, instituteId: true },
    });
    assertBranchInScope(ctx, b);
    return b;
  }

  private async findScoped(ctx: AccessContext, id: string): Promise<Row> {
    const a = await this.prisma.paymentGatewayAccount.findFirst({
      where: { id, instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) },
      select: SELECT,
    });
    if (!a) throw ApiError.notFound('Payment gateway account not found');
    return a;
  }

  private async keySecret(instituteId: string, id: string): Promise<string> {
    const r = await this.prisma.paymentGatewayAccount.findUniqueOrThrow({
      where: { id },
      select: { instituteId: true, branchId: true, env: true, keySecretEnc: true },
    });
    if (r.instituteId !== instituteId) throw ApiError.notFound('Payment gateway account not found');
    return this.box.decrypt(r.keySecretEnc, secretAad(r, 'key_secret'));
  }

  private async lock(tx: Prisma.TransactionClient, id: string) {
    await tx.$queryRaw`SELECT id FROM payment_gateway_accounts WHERE id = ${id}::uuid FOR UPDATE`;
  }

  private async uniqueGuard<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const target = JSON.stringify(e.meta ?? {});
        if (target.includes('one_active')) {
          throw ApiError.conflict(
            'GATEWAY_ALREADY_ACTIVE',
            'This branch already has an active payment account. Disable it first.',
          );
        }
        throw ApiError.conflict(
          'GATEWAY_ACCOUNT_EXISTS',
          'This branch already has a payment account for this mode. Edit it or disable it first.',
        );
      }
      throw e;
    }
  }

  private checkMessage(c: CredentialCheck): string {
    if (c.ok) return '';
    if (c.reason === 'invalid_credentials') return 'Razorpay rejected the Key ID or Key Secret';
    if (c.reason === 'unreachable')
      return 'Could not reach Razorpay. Check the internet connection.';
    return `Razorpay returned an unexpected response (HTTP ${c.httpStatus ?? '?'})`;
  }

  private checkError(c: CredentialCheck): ApiError {
    if (!c.ok && c.reason === 'invalid_credentials') {
      return ApiError.unprocessable('GATEWAY_CREDENTIALS_INVALID', this.checkMessage(c));
    }
    return new ApiError(HttpStatus.BAD_GATEWAY, 'GATEWAY_UNREACHABLE', this.checkMessage(c));
  }

  private async auditVerify(
    ctx: AccessContext,
    acc: Row,
    ok: boolean,
    error: string | null,
    rid?: string,
  ) {
    await this.audit.log({
      action: ok ? 'gateway_account.verified' : 'gateway_account.verify_failed',
      entityType: 'payment_gateway_account',
      entityId: acc.id,
      instituteId: ctx.instituteId,
      branchId: acc.branch.id,
      actorUserId: ctx.userId,
      after: { keyId: acc.keyId, ...(error ? { error } : {}) },
      requestId: rid,
    });
  }
}
