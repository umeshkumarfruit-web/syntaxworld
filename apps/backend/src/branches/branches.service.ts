import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { branchIdsWhere } from '../access/scope';
import { ActionOtpService, type OtpSent } from '../action-otp/action-otp.service';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { paged, skipTake } from '../common/pagination';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { BranchListQueryDto, CreateBranchDto, UpdateBranchDto } from './branches.dto';

const BRANCH_SELECT = {
  id: true,
  code: true,
  name: true,
  address: true,
  phone: true,
  latitude: true,
  longitude: true,
  geofenceRadiusM: true,
  brandName: true,
  logoFileId: true,
  brandColor: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BranchSelect;

type BranchRow = Prisma.BranchGetPayload<{ select: typeof BRANCH_SELECT }>;

function view(b: BranchRow) {
  return {
    ...b,
    latitude: b.latitude?.toString() ?? null,
    longitude: b.longitude?.toString() ?? null,
  };
}

function toData<T extends CreateBranchDto | UpdateBranchDto>(
  dto: T,
): Omit<T, 'latitude' | 'longitude'> & { latitude?: string; longitude?: string } {
  return {
    ...dto,
    latitude: dto.latitude === undefined ? undefined : dto.latitude.toFixed(6),
    longitude: dto.longitude === undefined ? undefined : dto.longitude.toFixed(6),
  };
}

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly otp: ActionOtpService,
  ) {}

  /** Scope wala WHERE: apna institute + (SA: saari | baaki: sirf apni branches) + deleted nahi */
  private scoped(ctx: AccessContext, extra: Prisma.BranchWhereInput = {}): Prisma.BranchWhereInput {
    return { instituteId: ctx.instituteId, deletedAt: null, id: branchIdsWhere(ctx), ...extra };
  }

  async list(ctx: AccessContext, q: BranchListQueryDto) {
    const where = this.scoped(ctx, {
      ...(q.isActive === undefined ? {} : { isActive: q.isActive }),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: 'insensitive' } },
              { code: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    });
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.branch.findMany({
        where,
        select: BRANCH_SELECT,
        orderBy: { code: 'asc' },
        ...skipTake(q),
      }),
      this.prisma.branch.count({ where }),
    ]);
    return paged(rows.map(view), total, q);
  }

  async get(ctx: AccessContext, id: string) {
    const b = await this.prisma.branch.findFirst({
      where: this.scoped(ctx, { id }),
      select: BRANCH_SELECT,
    });
    // Doosre institute ki / scope ke bahar ki branch: 404 (pata bhi na chale ki hai)
    if (!b || (ctx.branchScope !== 'all' && !ctx.branchScope.includes(b.id))) {
      throw ApiError.notFound('Branch not found');
    }
    return view(b);
  }

  /** Logo: apne institute ki image file honi chahiye */
  private async assertLogo(ctx: AccessContext, fileId: string | null | undefined) {
    if (!fileId) return;
    const f = await this.prisma.file.findFirst({
      where: { id: fileId, instituteId: ctx.instituteId, deletedAt: null },
      select: { mimeType: true },
    });
    if (!f) throw ApiError.unprocessable('LOGO_NOT_FOUND', 'Logo file not found');
    if (!f.mimeType.startsWith('image/')) {
      throw ApiError.unprocessable('LOGO_NOT_IMAGE', 'Logo must be an image (PNG, JPG or WebP)');
    }
  }

  async create(ctx: AccessContext, dto: CreateBranchDto, requestId?: string) {
    await this.assertLogo(ctx, dto.logoFileId);
    try {
      const b = await this.prisma.$transaction(async (tx) => {
        const created = await tx.branch.create({
          data: { ...toData(dto), instituteId: ctx.instituteId },
          select: BRANCH_SELECT,
        });
        await this.audit.log(
          {
            action: 'branch.created',
            entityType: 'branch',
            entityId: created.id,
            instituteId: ctx.instituteId,
            branchId: created.id,
            actorUserId: ctx.userId,
            after: { code: created.code, name: created.name },
            requestId,
          },
          tx,
        );
        return created;
      });
      return view(b);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('BRANCH_CODE_TAKEN', `Branch code ${dto.code} already exists`);
      }
      throw e;
    }
  }

  async update(ctx: AccessContext, id: string, dto: UpdateBranchDto, requestId?: string) {
    const before = await this.get(ctx, id);
    await this.assertLogo(ctx, dto.logoFileId);
    try {
      const b = await this.prisma.$transaction(async (tx) => {
        const updated = await tx.branch.update({
          where: { id: before.id },
          data: toData(dto),
          select: BRANCH_SELECT,
        });
        await this.audit.log(
          {
            action: dto.isActive === false ? 'branch.deactivated' : 'branch.updated',
            entityType: 'branch',
            entityId: id,
            instituteId: ctx.instituteId,
            branchId: id,
            actorUserId: ctx.userId,
            before: JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue,
            after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
            requestId,
          },
          tx,
        );
        return updated;
      });
      return view(b);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw ApiError.conflict('BRANCH_CODE_TAKEN', `Branch code ${dto.code} already exists`);
      }
      throw e;
    }
  }

  /** Soft delete. Chalte batch ya pending fees ho toh 409 (docs/07). */
  /** Active batch / pending dues wali branch delete nahi hoti (409) */
  private async assertDeletable(ctx: AccessContext, id: string) {
    const b = await this.get(ctx, id);
    const [liveBatches, openFees] = await this.prisma.$transaction([
      this.prisma.batch.count({
        where: {
          instituteId: ctx.instituteId,
          branchId: id,
          deletedAt: null,
          status: { in: ['upcoming', 'running'] },
        },
      }),
      this.prisma.studentFeeAccount.count({
        where: {
          instituteId: ctx.instituteId,
          branchId: id,
          status: 'open',
          balanceAmount: { gt: 0 },
        },
      }),
    ]);
    if (liveBatches > 0 || openFees > 0) {
      throw ApiError.conflict(
        'BRANCH_IN_USE',
        `Branch has ${liveBatches} active batch(es) and ${openFees} fee account(s) with pending dues`,
      );
    }
    return b;
  }

  /** Delete se pehle Super Admin ke WhatsApp par OTP (sirf tab jab branch delete ho sakti ho) */
  async requestDeleteOtp(ctx: AccessContext, id: string, requestId?: string): Promise<OtpSent> {
    await this.assertDeletable(ctx, id);
    return this.otp.request(ctx, 'branch.delete', id, requestId);
  }

  async remove(
    ctx: AccessContext,
    id: string,
    otp: string | undefined,
    requestId?: string,
  ): Promise<void> {
    const b = await this.assertDeletable(ctx, id);
    const otpId = await this.otp.verify(ctx, 'branch.delete', id, otp);
    await this.prisma.$transaction(async (tx) => {
      await this.otp.markUsed(otpId, tx);
      await tx.branch.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      await this.audit.log(
        {
          action: 'branch.deleted',
          entityType: 'branch',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: id,
          actorUserId: ctx.userId,
          before: { code: b.code, name: b.name },
          after: { deleted: true, verifiedBy: 'whatsapp_otp' },
          requestId,
        },
        tx,
      );
    });
  }
}
