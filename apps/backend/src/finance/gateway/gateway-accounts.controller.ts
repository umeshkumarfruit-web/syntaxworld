import {
  Body,
  Controller,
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
import type { Request } from 'express';
import type { AccessContext } from '../../access/access-context';
import { CurrentUser, RequirePermissions } from '../../common/decorators';
import {
  CreateGatewayAccountDto,
  DisableGatewayAccountDto,
  GatewayAccountQueryDto,
  UpdateGatewayAccountDto,
} from './gateway-accounts.dto';
import { GatewayAccountsService } from './gateway-accounts.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Finance: payment gateway')
@ApiBearerAuth('access-token')
@Controller('finance/gateway-accounts')
export class GatewayAccountsController {
  constructor(private readonly svc: GatewayAccountsService) {}

  @RequirePermissions('finance.gateway.read')
  @Get()
  @ApiOperation({
    summary: 'Branch payment accounts (?branchId&status). Secrets are never returned.',
  })
  list(@CurrentUser() ctx: AccessContext, @Query() q: GatewayAccountQueryDto) {
    return this.svc.list(ctx, q);
  }

  @RequirePermissions('finance.gateway.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.svc.get(ctx, id) };
  }

  @RequirePermissions('finance.gateway.manage')
  @Post()
  @ApiOperation({ summary: 'Connect a Razorpay account to a branch (starts as draft)' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateGatewayAccountDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('finance.gateway.manage')
  @Patch(':id')
  @ApiOperation({
    summary: 'Rotate credentials or edit details. New keys are verified before saving.',
  })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateGatewayAccountDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('finance.gateway.manage')
  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Test connection with Razorpay (read-only call, no money moves)' })
  async verify(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.svc.verify(ctx, id, req.requestId) };
  }

  @RequirePermissions('finance.gateway.manage')
  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start accepting online payments on this account (one active per branch)',
  })
  async activate(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.svc.activate(ctx, id, req.requestId) };
  }

  @RequirePermissions('finance.gateway.manage')
  @Post(':id/disable')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Stop online payments on this account (reason required, cannot be undone)',
  })
  async disable(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: DisableGatewayAccountDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.disable(ctx, id, dto, req.requestId) };
  }
}
