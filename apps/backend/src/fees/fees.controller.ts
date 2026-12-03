import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { CreateFeePlanDto, FeePlanListQueryDto, UpdateFeePlanDto } from './fee-plans.dto';
import { FeePlansService } from './fee-plans.service';
import { FeeAccountsService } from './fee-accounts.service';
import {
  ApplyDiscountDto,
  BranchFilterDto,
  DiscountListQueryDto,
  DuesQueryDto,
  FeeAccountListQueryDto,
  RejectDiscountDto,
  RescheduleInstallmentDto,
  RestructureScheduleDto,
} from './fees.dto';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('fee-plans')
export class FeePlansController {
  constructor(private readonly plans: FeePlansService) {}

  @RequirePermissions('fees.plans.read')
  @Get()
  @ApiOperation({ summary: '?courseId&isActive' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: FeePlanListQueryDto) {
    return this.plans.list(ctx, q);
  }

  @RequirePermissions('fees.plans.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.plans.get(ctx, id) };
  }

  @RequirePermissions('fees.plans.manage')
  @Post()
  @ApiOperation({
    summary: 'SA: { courseId, name, totalAmount, installments[] }. EMI ka jod = total',
  })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateFeePlanDto,
    @Req() req: Request,
  ) {
    return { data: await this.plans.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('fees.plans.manage')
  @Patch(':id')
  @ApiOperation({ summary: 'SA: purane students ke EMI par asar nahi padta' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateFeePlanDto,
    @Req() req: Request,
  ) {
    return { data: await this.plans.update(ctx, id, dto, req.requestId) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('fee-accounts')
export class FeeAccountsController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @RequirePermissions('fees.read')
  @Get()
  @ApiOperation({ summary: '?branchId&batchId&studentId&status&overdue=true&q. Pending fees list' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: FeeAccountListQueryDto) {
    return this.accounts.list(ctx, q);
  }

  @RequirePermissions('fees.read')
  @Get(':id')
  @ApiOperation({ summary: 'EMI schedule, discounts, payments, balance. Student sirf apna' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.accounts.get(ctx, id) };
  }

  @RequirePermissions('fees.reschedule')
  @Put(':id/schedule')
  @ApiOperation({
    summary:
      'Ek student ki bachi hui EMI nayi: { installments: [{dueDate, amount}], reason }. Jod = balance',
  })
  async restructure(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: RestructureScheduleDto,
    @Req() req: Request,
  ) {
    return { data: await this.accounts.restructure(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('fees.discount.apply')
  @Post(':id/discounts')
  @ApiOperation({
    summary:
      'Limit ke andar turant approved. Zyada: 422 DISCOUNT_LIMIT_EXCEEDED, ya requestApproval=true par pending',
  })
  async discount(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: ApplyDiscountDto,
    @Req() req: Request,
  ) {
    return { data: await this.accounts.applyDiscount(ctx, id, dto, req.requestId) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('discounts')
export class DiscountsController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @RequirePermissions('fees.discount.apply')
  @Get()
  @ApiOperation({ summary: '?branchId&status=pending. Approval wali list' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: DiscountListQueryDto) {
    return this.accounts.listDiscounts(ctx, q);
  }

  @RequirePermissions('fees.discount.approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.accounts.approveDiscount(ctx, id, req.requestId) };
  }

  @RequirePermissions('fees.discount.approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  async reject(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: RejectDiscountDto,
    @Req() req: Request,
  ) {
    return { data: await this.accounts.rejectDiscount(ctx, id, dto.reason, req.requestId) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('fee-installments')
export class FeeInstallmentsController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @RequirePermissions('fees.reschedule')
  @Patch(':id')
  @ApiOperation({ summary: 'EMI ki due date aage karna. Reason zaroori (audit log)' })
  async reschedule(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: RescheduleInstallmentDto,
    @Req() req: Request,
  ) {
    return { data: await this.accounts.reschedule(ctx, id, dto, req.requestId) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('fees')
export class FeesController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @RequirePermissions('fees.read')
  @Get('dues')
  @ApiOperation({ summary: '?branchId&window=today|week|month|overdue. Due EMI + student phone' })
  dues(@CurrentUser() ctx: AccessContext, @Query() q: DuesQueryDto) {
    return this.accounts.dues(ctx, q);
  }

  @RequirePermissions('fees.read')
  @Get('summary')
  @ApiOperation({ summary: '?branchId. Kul baaki, overdue, is hafte due, is mahine collection' })
  async summary(@CurrentUser() ctx: AccessContext, @Query() q: BranchFilterDto) {
    return { data: await this.accounts.summary(ctx, q.branchId) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('students')
export class StudentFeesController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @RequirePermissions('fees.read')
  @Get(':id/fees')
  @ApiOperation({ summary: 'Student ke saare fee accounts + EMI + payments' })
  async fees(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.accounts.forStudent(ctx, id) };
  }
}

@ApiTags('Fees')
@ApiBearerAuth('access-token')
@Controller('me/fees')
export class MyFeesController {
  constructor(private readonly accounts: FeeAccountsService) {}

  @AnyAuthenticated()
  @Get()
  @ApiOperation({ summary: 'Student: meri fees, EMI aur payments' })
  async mine(@CurrentUser() ctx: AccessContext) {
    return { data: await this.accounts.mine(ctx) };
  }
}
