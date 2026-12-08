import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const ORDER_STATUSES = ['created', 'paid', 'failed', 'expired', 'needs_review'] as const;

export class CreateOnlineOrderDto {
  @ApiProperty({ description: 'Student ka apna fee account' })
  @IsUUID()
  feeAccountId: string;

  @ApiPropertyOptional({
    example: 5000,
    description:
      'Rupees. Na diya toh agli due installment ka baaki amount. Min 100 (ya poora balance agar kam ho), max balance.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10_000_000)
  amount?: number;
}

export class CreateBatchOrderDto {
  @ApiProperty({ description: 'Batch with online admission turned on' })
  @IsUUID()
  batchId: string;

  @ApiPropertyOptional({
    description: "Active fee plan of the batch's course. Default: the batch's online fee plan",
  })
  @IsOptional()
  @IsUUID()
  feePlanId?: string;

  @ApiPropertyOptional({
    enum: ['full', 'first_installment'],
    default: 'full',
    description: 'full = whole plan total now; first_installment = pay EMI 1 now, rest from Fees',
  })
  @IsOptional()
  @IsIn(['full', 'first_installment'])
  payment?: 'full' | 'first_installment';
}

/** Razorpay Checkout ke success handler se aayi teen values */
export class VerifyOnlinePaymentDto {
  @ApiProperty({ example: 'order_N5abc123' })
  @IsString()
  @Matches(/^order_[A-Za-z0-9]{6,40}$/)
  razorpayOrderId: string;

  @ApiProperty({ example: 'pay_N5abc123' })
  @IsString()
  @Matches(/^pay_[A-Za-z0-9]{6,40}$/)
  razorpayPaymentId: string;

  @ApiProperty({ description: 'hex HMAC-SHA256' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  razorpaySignature: string;
}

export class OnlineOrderListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ORDER_STATUSES })
  @IsOptional()
  @IsIn(ORDER_STATUSES)
  status?: (typeof ORDER_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  feeAccountId?: string;

  @ApiPropertyOptional({ example: '2026-11-01', description: 'Created on/after (institute day)' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  to?: string;
}
