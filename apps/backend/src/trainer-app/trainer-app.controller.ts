import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { UpdateStaffPhotoDto } from './trainer-app.dto';
import { TrainerAppService } from './trainer-app.service';

@ApiTags('Trainer app')
@ApiBearerAuth('access-token')
@Controller('me')
export class TrainerMeController {
  constructor(private readonly svc: TrainerAppService) {}

  @AnyAuthenticated()
  @Get('staff-profile')
  @ApiOperation({ summary: 'Own staff profile: employee code, branch, assigned batches/courses (no salary)' })
  async profile(@CurrentUser() ctx: AccessContext) {
    return { data: await this.svc.profile(ctx) };
  }

  @AnyAuthenticated()
  @Patch('staff-profile')
  @ApiOperation({ summary: 'Change own profile photo (the only self-editable field)' })
  async photo(@CurrentUser() ctx: AccessContext, @Body() dto: UpdateStaffPhotoDto, @Req() req: Request) {
    return { data: await this.svc.updatePhoto(ctx, dto.photoFileId, req.requestId) };
  }

  @RequirePermissions('attendance.mark')
  @Get('trainer/summary')
  @ApiOperation({ summary: "Trainer dashboard: assigned batches, students, today's classes, pending attendance" })
  async summary(@CurrentUser() ctx: AccessContext) {
    return { data: await this.svc.summary(ctx) };
  }
}
