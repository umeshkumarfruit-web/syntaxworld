import { Injectable } from '@nestjs/common';
import type { AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import type { UpdateInstituteSettingsDto } from './institute.dto';

const SETTINGS_SELECT = {
  currency: true,
  timezone: true,
  branchAdminMaxDiscountPct: true,
  geofenceDefaultRadiusM: true,
  receiptFooter: true,
  branding: true,
  updatedAt: true,
} as const;

/** Hamesha user ka APNA institute (token se) - koi :id nahi, isliye doosre tenant tak pahunch hi nahi */
@Injectable()
export class InstituteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get(ctx: AccessContext) {
    const inst = await this.prisma.institute.findUniqueOrThrow({
      where: { id: ctx.instituteId },
      select: {
        id: true,
        name: true,
        slug: true,
        status: true,
        createdAt: true,
        settings: { select: SETTINGS_SELECT },
      },
    });
    return {
      ...inst,
      settings: inst.settings && {
        ...inst.settings,
        branchAdminMaxDiscountPct: inst.settings.branchAdminMaxDiscountPct.toString(),
      },
    };
  }

  async updateSettings(ctx: AccessContext, dto: UpdateInstituteSettingsDto, requestId?: string) {
    const before = await this.get(ctx);
    const settings: Prisma.InstituteSettingsUncheckedUpdateInput = {};
    if (dto.timezone !== undefined) settings.timezone = dto.timezone;
    if (dto.branchAdminMaxDiscountPct !== undefined) {
      settings.branchAdminMaxDiscountPct = dto.branchAdminMaxDiscountPct.toFixed(2);
    }
    if (dto.geofenceDefaultRadiusM !== undefined)
      settings.geofenceDefaultRadiusM = dto.geofenceDefaultRadiusM;
    if (dto.receiptFooter !== undefined) settings.receiptFooter = dto.receiptFooter;
    if (dto.branding !== undefined) {
      const current = (before.settings?.branding ?? {}) as Record<string, unknown>;
      settings.branding = { ...current, ...dto.branding } as Prisma.InputJsonValue;
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.name !== undefined) {
        await tx.institute.update({ where: { id: ctx.instituteId }, data: { name: dto.name } });
      }
      await tx.instituteSettings.upsert({
        where: { instituteId: ctx.instituteId },
        create: {
          ...(settings as Prisma.InstituteSettingsUncheckedCreateInput),
          instituteId: ctx.instituteId,
        },
        update: settings,
      });
      await this.audit.log(
        {
          action: 'institute.settings_updated',
          entityType: 'institute',
          entityId: ctx.instituteId,
          instituteId: ctx.instituteId,
          actorUserId: ctx.userId,
          before: JSON.parse(JSON.stringify(before)) as Prisma.InputJsonValue,
          after: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
    return this.get(ctx);
  }
}
