import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { CreateFeeAccountDto } from '../fees/fees.dto';
import {
  CreateEnrollmentDto,
  EnrollmentListQueryDto,
  EnrollmentStatusDto,
} from './enrollments.dto';
import { EnrollmentsService } from './enrollments.service';

@ApiTags('Enrollments')
@ApiBearerAuth('access-token')
@Controller('enrollments')
export class EnrollmentsController {
  constructor(private readonly enrollments: EnrollmentsService) {}

  @RequirePermissions('enrollments.create')
  @Post()
  @ApiOperation({
    summary:
      'Student ko batch mein jodna. feePlanId (+ discount) diya ho toh fee account + EMI ek hi transaction mein',
  })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateEnrollmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.enrollments.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('enrollments.read')
  @Get()
  @ApiOperation({ summary: '?branchId&batchId&studentId&status' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: EnrollmentListQueryDto) {
    return this.enrollments.list(ctx, q);
  }

  @RequirePermissions('fees.reschedule')
  @Post(':id/fee-account')
  @ApiOperation({
    summary:
      'Purane enrollment ko fee plan se jodna. EMI dates scheduleFrom (default: enrolledOn) se',
  })
  async attachFeePlan(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CreateFeeAccountDto,
    @Req() req: Request,
  ) {
    return { data: await this.enrollments.attachFeePlan(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('enrollments.update')
  @Patch(':id/status')
  @ApiOperation({ summary: 'Drop / complete. Pending fees jawab mein' })
  async status(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: EnrollmentStatusDto,
    @Req() req: Request,
  ) {
    return { data: await this.enrollments.setStatus(ctx, id, dto, req.requestId) };
  }
}
