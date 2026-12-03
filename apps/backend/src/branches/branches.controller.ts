import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { OtpBodyDto } from '../action-otp/action-otp.dto';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import {
  BranchListQueryDto,
  CreateBranchDto,
  UpdateBranchDto,
  UpdateBranchProfileDto,
} from './branches.dto';
import { BranchesService } from './branches.service';

@ApiTags('Branches')
@ApiBearerAuth('access-token')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @RequirePermissions('branches.read')
  @Get()
  @ApiOperation({ summary: 'SA ko saari branches, BA/Trainer ko sirf apni' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: BranchListQueryDto) {
    return this.branches.list(ctx, q);
  }

  @RequirePermissions('branches.create')
  @Post()
  @ApiOperation({ summary: 'Nayi branch (SA)' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateBranchDto,
    @Req() req: Request,
  ) {
    return { data: await this.branches.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('branches.read')
  @Get(':id')
  @ApiOperation({ summary: 'Ek branch (scope ke bahar = 404)' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return { data: await this.branches.get(ctx, id) };
  }

  @RequirePermissions('branches.profile.update')
  @Patch(':id/profile')
  @ApiOperation({
    summary: 'Branch Admin: apni branch ka naam, address, phone, logo, theme (doosri branch = 404)',
  })
  async updateProfile(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBranchProfileDto,
    @Req() req: Request,
  ) {
    return { data: await this.branches.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('branches.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Branch edit / activate / deactivate (SA)' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBranchDto,
    @Req() req: Request,
  ) {
    return { data: await this.branches.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('branches.delete')
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post(':id/delete-otp')
  @ApiOperation({ summary: 'Delete OTP Super Admin ke WhatsApp par (5 min valid)' })
  async deleteOtp(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.branches.requestDeleteOtp(ctx, id, req.requestId) };
  }

  @RequirePermissions('branches.delete')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete (SA) - WhatsApp OTP zaroori. Active batch / pending fees ho toh 409',
  })
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: OtpBodyDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.branches.remove(ctx, id, dto.otp, req.requestId);
  }
}
