import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../../access/access-context';
import { CurrentUser, Public, RequirePermissions } from '../../common/decorators';
import {
  CreateBatchOrderDto,
  CreateOnlineOrderDto,
  OnlineOrderListQueryDto,
  VerifyOnlinePaymentDto,
} from './online-payments.dto';
import { OnlinePaymentsService } from './online-payments.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Finance: online payments')
@ApiBearerAuth('access-token')
@Controller('finance/online-payments')
export class OnlinePaymentsController {
  constructor(private readonly svc: OnlinePaymentsService) {}

  @RequirePermissions('payments.read')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('orders')
  @ApiOperation({
    summary:
      'Student: create a Razorpay order for own fee account. Amount is checked by the server; the branch account comes from the fee account.',
  })
  async createOrder(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateOnlineOrderDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createOrder(ctx, dto, req.requestId) };
  }

  @RequirePermissions('payments.read')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('batch-orders')
  @ApiOperation({
    summary:
      'Student: buy a batch (full fee, online admission on). Enrollment is created when the payment is captured.',
  })
  async createBatchOrder(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateBatchOrderDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createBatchOrder(ctx, dto, req.requestId) };
  }

  @RequirePermissions('payments.read')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Student: confirm a Checkout payment (signature + Razorpay status check)',
  })
  async verify(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: VerifyOnlinePaymentDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.verify(ctx, dto, req.requestId) };
  }

  @RequirePermissions('payments.read')
  @Get()
  @ApiOperation({
    summary:
      'Online payment attempts (staff: branch scope; student: own). ?status=created for pending',
  })
  list(@CurrentUser() ctx: AccessContext, @Query() q: OnlineOrderListQueryDto) {
    return this.svc.list(ctx, q);
  }

  @RequirePermissions('payments.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.svc.get(ctx, id) };
  }

  @RequirePermissions('payments.read')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':id/reconcile')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Check status with Razorpay now ("Check status" button)' })
  async reconcile(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.svc.refresh(ctx, id) };
  }
}

/** Razorpay webhooks. Login nahi; signature (branch ka webhook secret) hi pehchaan hai. */
@ApiTags('Finance: online payments')
@Controller('finance/webhooks')
export class RazorpayWebhookController {
  constructor(private readonly svc: OnlinePaymentsService) {}

  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Post('razorpay/:gatewayAccountId')
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  razorpay(
    @Param('gatewayAccountId', uuid()) id: string,
    @Req() req: Request,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
  ) {
    return this.svc.webhook(id, req.rawBody, req.body as unknown, signature, eventId);
  }
}
