import { Body, Controller, Headers, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { CreateAdmissionDto } from './admissions.dto';
import { AdmissionsService } from './admissions.service';

@ApiTags('Admissions')
@ApiBearerAuth('access-token')
@Controller('admissions')
export class AdmissionsController {
  constructor(private readonly admissions: AdmissionsService) {}

  @RequirePermissions('students.create', 'enrollments.create')
  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: false, description: 'Payment ho toh zaroori' })
  @ApiOperation({
    summary:
      'Offline admission ek transaction mein: student + ID + enrollment + fee plan + discount + pehli payment',
  })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateAdmissionDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.admissions.create(ctx, dto, key, req.requestId);
    if (r.replayed) {
      res.status(200);
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return { data: r };
  }
}
