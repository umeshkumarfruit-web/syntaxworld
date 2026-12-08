import { Injectable } from '@nestjs/common';
import { canAccessBranch, hasRole, type AccessContext } from '../access/access-context';
import { AuditService } from '../audit/audit.service';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { ZONE_MIN_RADIUS_M, type CreateZoneDto, type UpdateZoneDto } from './zones.dto';

export function metres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export type FenceResult = {
  /** Koi zone / branch location set hai? */
  configured: boolean;
  inside: boolean;
  /** Sabse paas wale zone ki seema se doori (andar ho toh 0) */
  outsideByM: number | null;
  /** Sabse paas wale zone ke center se doori */
  distanceM: number | null;
  zoneName: string | null;
  /** Sabse paas wale zone ki range (meter) */
  radiusM: number | null;
};

const ZONE_SELECT = {
  id: true,
  branchId: true,
  name: true,
  latitude: true,
  longitude: true,
  radiusM: true,
  appliesTo: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  branch: { select: { id: true, code: true, name: true } },
} satisfies Prisma.AttendanceZoneSelect;

type ZoneRow = Prisma.AttendanceZoneGetPayload<{ select: typeof ZONE_SELECT }>;
const view = (z: ZoneRow) => ({
  ...z,
  latitude: Number(z.latitude),
  longitude: Number(z.longitude),
});

/**
 * Attendance zones: Branch Admin (apni branch), Super Admin / Developer (saari branches).
 * Zone ho toh self check-in sirf zone ke andar se; koi zone na ho toh purana branch location + radius.
 */
@Injectable()
export class AttendanceZonesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private canBranch(ctx: AccessContext, branchId: string) {
    return hasRole(ctx, 'developer') || canAccessBranch(ctx, branchId);
  }

  private async branch(ctx: AccessContext, branchId: string) {
    const b = await this.prisma.branch.findFirst({
      where: { id: branchId, instituteId: ctx.instituteId, deletedAt: null },
      select: { id: true },
    });
    if (!b) throw ApiError.notFound('Branch not found');
    if (!this.canBranch(ctx, branchId))
      throw ApiError.forbidden('This branch is not in your scope');
    return b;
  }

  async list(ctx: AccessContext, branchId?: string) {
    if (branchId) await this.branch(ctx, branchId);
    const all = hasRole(ctx, 'developer') || ctx.branchScope === 'all';
    const rows = await this.prisma.attendanceZone.findMany({
      where: {
        instituteId: ctx.instituteId,
        branch: { deletedAt: null },
        ...(branchId ? { branchId } : all ? {} : { branchId: { in: ctx.branchScope as string[] } }),
      },
      orderBy: [{ branchId: 'asc' }, { createdAt: 'asc' }],
      select: ZONE_SELECT,
    });
    return rows.map(view);
  }

  private async find(ctx: AccessContext, id: string) {
    const z = await this.prisma.attendanceZone.findFirst({
      where: { id, instituteId: ctx.instituteId },
      select: ZONE_SELECT,
    });
    if (!z || !this.canBranch(ctx, z.branchId)) throw ApiError.notFound('Zone not found');
    return z;
  }

  async create(ctx: AccessContext, dto: CreateZoneDto, requestId?: string) {
    await this.branch(ctx, dto.branchId);
    const count = await this.prisma.attendanceZone.count({ where: { branchId: dto.branchId } });
    if (count >= 20) {
      throw ApiError.unprocessable('TOO_MANY_ZONES', 'A branch can have at most 20 zones');
    }
    return this.prisma.$transaction(async (tx) => {
      const z = await tx.attendanceZone.create({
        data: {
          instituteId: ctx.instituteId,
          branchId: dto.branchId,
          name: dto.name,
          latitude: dto.latitude.toFixed(6),
          longitude: dto.longitude.toFixed(6),
          radiusM: dto.radiusM,
          appliesTo: dto.appliesTo,
          isActive: dto.isActive ?? true,
          createdById: ctx.userId,
        },
        select: ZONE_SELECT,
      });
      await this.audit.log(
        {
          action: 'attendance_zone.created',
          entityType: 'attendance_zone',
          entityId: z.id,
          instituteId: ctx.instituteId,
          branchId: z.branchId,
          actorUserId: ctx.userId,
          after: { ...dto },
          requestId,
        },
        tx,
      );
      return view(z);
    });
  }

  async update(ctx: AccessContext, id: string, dto: UpdateZoneDto, requestId?: string) {
    const before = await this.find(ctx, id);
    if (dto.branchId && dto.branchId !== before.branchId) {
      throw ApiError.unprocessable('BRANCH_FIXED', 'A zone cannot move to another branch');
    }
    return this.prisma.$transaction(async (tx) => {
      const z = await tx.attendanceZone.update({
        where: { id },
        data: {
          name: dto.name,
          latitude: dto.latitude?.toFixed(6),
          longitude: dto.longitude?.toFixed(6),
          radiusM: dto.radiusM,
          appliesTo: dto.appliesTo,
          isActive: dto.isActive,
        },
        select: ZONE_SELECT,
      });
      await this.audit.log(
        {
          action: 'attendance_zone.updated',
          entityType: 'attendance_zone',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: z.branchId,
          actorUserId: ctx.userId,
          before: JSON.parse(JSON.stringify(view(before))) as Prisma.InputJsonValue,
          after: { ...dto },
          requestId,
        },
        tx,
      );
      return view(z);
    });
  }

  async remove(ctx: AccessContext, id: string, requestId?: string) {
    const z = await this.find(ctx, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.attendanceZone.delete({ where: { id } });
      await this.audit.log(
        {
          action: 'attendance_zone.deleted',
          entityType: 'attendance_zone',
          entityId: id,
          instituteId: ctx.instituteId,
          branchId: z.branchId,
          actorUserId: ctx.userId,
          before: JSON.parse(JSON.stringify(view(z))) as Prisma.InputJsonValue,
          requestId,
        },
        tx,
      );
    });
  }

  /** Kin branches mein is audience ke liye check-in set hai (zone ya purana branch location) */
  async configuredBranches(branchIds: string[], audience: 'students' | 'staff') {
    if (!branchIds.length) return new Set<string>();
    const [zones, branches] = await Promise.all([
      this.prisma.attendanceZone.findMany({
        where: {
          branchId: { in: branchIds },
          isActive: true,
          appliesTo: { in: [audience, 'both'] },
        },
        select: { branchId: true },
        distinct: ['branchId'],
      }),
      this.prisma.branch.findMany({
        where: { id: { in: branchIds }, latitude: { not: null }, longitude: { not: null } },
        select: { id: true },
      }),
    ]);
    return new Set([...zones.map((z) => z.branchId), ...branches.map((b) => b.id)]);
  }

  /**
   * Location kisi active zone (is audience ka) ke andar hai?
   * Koi zone nahi -> purana branch location + radius (branch ka ya institute default).
   */
  async check(
    branchId: string,
    audience: 'students' | 'staff',
    lat: number,
    lng: number,
    defaultRadiusM: number,
  ): Promise<FenceResult> {
    const zones = await this.prisma.attendanceZone.findMany({
      where: { branchId, isActive: true, appliesTo: { in: [audience, 'both'] } },
      select: { name: true, latitude: true, longitude: true, radiusM: true },
    });
    let circles: { name: string | null; lat: number; lng: number; r: number }[] = zones.map(
      (z) => ({
        name: z.name,
        lat: Number(z.latitude),
        lng: Number(z.longitude),
        r: Math.max(ZONE_MIN_RADIUS_M, z.radiusM),
      }),
    );
    if (!circles.length) {
      const b = await this.prisma.branch.findUniqueOrThrow({
        where: { id: branchId },
        select: { latitude: true, longitude: true, geofenceRadiusM: true },
      });
      if (b.latitude === null || b.longitude === null) {
        return {
          configured: false,
          inside: false,
          outsideByM: null,
          distanceM: null,
          zoneName: null,
          radiusM: null,
        };
      }
      circles = [
        {
          name: null,
          lat: Number(b.latitude),
          lng: Number(b.longitude),
          r: Math.max(ZONE_MIN_RADIUS_M, b.geofenceRadiusM ?? defaultRadiusM),
        },
      ];
    }
    const best = circles
      .map((c) => {
        const d = metres(lat, lng, c.lat, c.lng);
        return { ...c, d, over: Math.max(0, d - c.r) };
      })
      .sort((a, b) => a.over - b.over || a.d - b.d)[0];
    return {
      configured: true,
      inside: best.over === 0,
      outsideByM: best.over,
      distanceM: best.d,
      zoneName: best.name,
      radiusM: best.r,
    };
  }
}
