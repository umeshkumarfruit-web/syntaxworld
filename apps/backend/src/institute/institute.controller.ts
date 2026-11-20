import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { UpdateInstituteSettingsDto } from './institute.dto';
import { InstituteService } from './institute.service';

@ApiTags('Institute')
@ApiBearerAuth('access-token')
@Controller('institute')
export class InstituteController {
  constructor(private readonly institute: InstituteService) {}

  @RequirePermissions('institute.read')
  @Get()
  @ApiOperation({ summary: 'Apna institute: naam, branding, settings (SA, BA)' })
  async get(@CurrentUser() ctx: AccessContext) {
    return { data: await this.institute.get(ctx) };
  }

  @RequirePermissions('institute.settings.update')
  @Patch('settings')
  @ApiOperation({
    summary: 'Settings: naam, timezone, discount limit, geofence, receipt footer, branding (SA)',
  })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: UpdateInstituteSettingsDto,
    @Req() req: Request,
  ) {
    return { data: await this.institute.updateSettings(ctx, dto, req.requestId) };
  }
}
