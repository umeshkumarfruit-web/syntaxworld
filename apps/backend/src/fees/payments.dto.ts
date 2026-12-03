import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class CreatePaymentDto {
  @ApiProperty()
  @IsUUID()
  feeAccountId: string;

  @ApiProperty({ example: 8000, description: 'Rupees. Baaki fees se zyada nahi' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10_000_000)
  amount: number;

  @ApiProperty({ enum: ['cash', 'upi'] })
  @IsIn(['cash', 'upi'])
  mode: 'cash' | 'upi';

  @ApiPropertyOptional({ example: '412345678901', description: 'UPI par zaroori (UTR / ref no.)' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9-]{6,60}$/)
  upiReference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export const PAYMENT_STATUSES = ['success', 'voided'] as const;

export class PaymentListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['cash', 'upi', 'online'] })
  @IsOptional()
  @IsIn(['cash', 'upi', 'online'])
  mode?: 'cash' | 'upi' | 'online';

  @ApiPropertyOptional({ enum: PAYMENT_STATUSES })
  @IsOptional()
  @IsIn(PAYMENT_STATUSES)
  status?: (typeof PAYMENT_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  collectedBy?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  feeAccountId?: string;

  @ApiPropertyOptional({ description: 'Sirf is batch ke students ki payments' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ description: 'Sirf is course ke batches ke students ki payments' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ example: '2026-11-01', description: 'Institute timezone ka din' })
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

export class ReasonDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class CreateRefundDto extends ReasonDto {
  @ApiProperty({ example: 3000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10_000_000)
  amount: number;
}

export class RefundListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['requested', 'approved', 'paid', 'rejected'] })
  @IsOptional()
  @IsIn(['requested', 'approved', 'paid', 'rejected'])
  status?: 'requested' | 'approved' | 'paid' | 'rejected';
}

export class CreateCashClosingDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty({ example: '2026-11-21', description: 'Aaj ya pichhla din (future nahi)' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  businessDate: string;

  @ApiProperty({ example: 15500, description: 'Galle mein gina hua cash' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  countedCash: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class CashExpectedQueryDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional({ description: 'Default: aaj' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  businessDate?: string;
}

export class CashClosingListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  to?: string;
}
