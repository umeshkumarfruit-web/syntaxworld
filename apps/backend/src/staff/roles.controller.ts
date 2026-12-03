import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { PrismaService } from '../database/prisma.service';
import { ASSIGNABLE_ROLE_KEYS } from '../access/permission-catalog';

@ApiTags('Staff & Roles')
@ApiBearerAuth('access-token')
@Controller()
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('roles.read')
  @Get('roles')
  @ApiOperation({ summary: 'System roles + is institute ke custom roles, permissions ke saath' })
  async roles(@CurrentUser() ctx: AccessContext) {
    const rows = await this.prisma.role.findMany({
      // Retired system roles (catalog se hataye gaye, jaise receptionist) list mein nahi
      where: {
        OR: [{ instituteId: null, key: { in: [...ASSIGNABLE_ROLE_KEYS] } }, { instituteId: ctx.instituteId }],
      },
      select: {
        id: true,
        key: true,
        name: true,
        isSystem: true,
        permissions: { select: { permission: { select: { key: true } } } },
      },
      orderBy: { key: 'asc' },
    });
    return {
      data: rows.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        isSystem: r.isSystem,
        permissions: r.permissions.map((p) => p.permission.key).sort(),
      })),
    };
  }

  @RequirePermissions('roles.read')
  @Get('permissions')
  @ApiOperation({ summary: 'Saari permissions ki list' })
  async permissions() {
    const rows = await this.prisma.permission.findMany({
      where: { module: { not: 'developer' } },
      select: { key: true, module: true, description: true },
      orderBy: { key: 'asc' },
    });
    return { data: rows };
  }
}
