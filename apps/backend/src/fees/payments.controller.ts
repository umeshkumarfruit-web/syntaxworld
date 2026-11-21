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
  Res,
  StreamableFile,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import {
  CashClosingListQueryDto,
  CashExpectedQueryDto,
  CreateCashClosingDto,
  CreatePaymentDto,
  CreateRefundDto,
  PaymentListQueryDto,
  ReasonDto,
  RefundListQueryDto,
} from './payments.dto';
import { PaymentsService } from './payments.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @RequirePermissions('fees.collect')
  @Post()
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'Retry par same key bhejein' })
  @ApiOperation({
    summary: 'Cash/UPI fees lena. Purani EMI pehle. Same key dobara: wahi payment (200)',
  })
  async collect(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.payments.collect(ctx, dto, key, req.requestId);
    res.status(r.replayed ? HttpStatus.OK : HttpStatus.CREATED);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return { data: r.payment };
  }

  @RequirePermissions('payments.read')
  @Get()
  @ApiOperation({ summary: '?branchId&mode&status&collectedBy&studentId&feeAccountId&from&to' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: PaymentListQueryDto) {
    return this.payments.list(ctx, q);
  }

  @RequirePermissions('payments.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.payments.get(ctx, id) };
  }

  @RequirePermissions('receipts.read')
  @Get(':id/receipt.pdf')
  @ApiOperation({ summary: 'Receipt PDF (A5)' })
  async receipt(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const f = await this.payments.receiptPdf(ctx, id);
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(f.data, {
      type: 'application/pdf',
      disposition: `inline; filename="${f.name}"`,
    });
  }

  @RequirePermissions('payments.void')
  @Post(':id/void')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'SA: galat entry void. EMI/balance wapas. Refund ya band cash din par nahi',
  })
  async void(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: ReasonDto,
    @Req() req: Request,
  ) {
    return { data: await this.payments.void(ctx, id, dto.reason, req.requestId) };
  }

  @RequirePermissions('refunds.request')
  @Post(':id/refunds')
  @ApiOperation({ summary: 'Refund request (ek payment par ek waqt mein ek)' })
  async refund(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: CreateRefundDto,
    @Req() req: Request,
  ) {
    return { data: await this.payments.requestRefund(ctx, id, dto, req.requestId) };
  }
}

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@Controller('refunds')
export class RefundsController {
  constructor(private readonly payments: PaymentsService) {}

  @RequirePermissions('refunds.request')
  @Get()
  @ApiOperation({ summary: '?branchId&status' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: RefundListQueryDto) {
    return this.payments.listRefunds(ctx, q);
  }

  @RequirePermissions('refunds.request')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.payments.getRefund(ctx, id) };
  }

  @RequirePermissions('refunds.approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.payments.decideRefund(ctx, id, 'approve', undefined, req.requestId) };
  }

  @RequirePermissions('refunds.approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  async reject(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: ReasonDto,
    @Req() req: Request,
  ) {
    return { data: await this.payments.decideRefund(ctx, id, 'reject', dto.reason, req.requestId) };
  }

  @RequirePermissions('refunds.approve')
  @Post(':id/mark-paid')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Paisa wapas diya: EMI/balance ghatta hai; dropped enrollment par account refunded',
  })
  async paid(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.payments.decideRefund(ctx, id, 'paid', undefined, req.requestId) };
  }
}

@ApiTags('Payments')
@ApiBearerAuth('access-token')
@Controller('cash-closings')
export class CashClosingsController {
  constructor(private readonly payments: PaymentsService) {}

  @RequirePermissions('cash.read')
  @Get('expected')
  @ApiOperation({ summary: '?branchId&businessDate. Din ka cash in - cash refund' })
  async expected(@CurrentUser() ctx: AccessContext, @Query() q: CashExpectedQueryDto) {
    return { data: await this.payments.expectedCash(ctx, q.branchId, q.businessDate) };
  }

  @RequirePermissions('cash.read')
  @Get()
  list(@CurrentUser() ctx: AccessContext, @Query() q: CashClosingListQueryDto) {
    return this.payments.listClosings(ctx, q);
  }

  @RequirePermissions('cash.close')
  @Post()
  @ApiOperation({ summary: 'Din band. Uske baad us din cash payment/void nahi' })
  async close(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateCashClosingDto,
    @Req() req: Request,
  ) {
    return { data: await this.payments.closeCash(ctx, dto, req.requestId) };
  }
}
