import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class DiscountInputDto {
  @ApiProperty({ enum: ['percent', 'flat'] })
  @IsIn(['percent', 'flat'])
  kind: 'percent' | 'flat';

  @ApiProperty({ example: 10, description: 'percent: 0.01-100 · flat: rupees' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  value: number;

  @ApiProperty({ example: 'Sibling discount' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class ApplyDiscountDto extends DiscountInputDto {
  @ApiPropertyOptional({
    default: false,
    description: 'Limit se zyada ho toh error ki jagah Super Admin approval ke liye bhejo',
  })
  @IsOptional()
  @IsBoolean()
  requestApproval?: boolean;
}

export class RejectDiscountDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class RescheduleInstallmentDto {
  @ApiProperty({ example: '2026-12-20', description: 'Sirf aage ki date' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  dueDate: string;

  @ApiProperty({ example: 'Parent requested 2 weeks' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class ScheduleItemDto {
  @ApiProperty({ example: '2026-12-10' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  dueDate: string;

  @ApiProperty({ example: 2000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  amount: number;
}

/** Ek student ki bachi hui EMI nayi banao (jama paisa waisa hi rehta hai) */
export class RestructureScheduleDto {
  @ApiProperty({ type: [ScheduleItemDto], description: 'Jod = bacha hua balance' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => ScheduleItemDto)
  installments: ScheduleItemDto[];

  @ApiProperty({ example: 'Parent asked for 5 smaller EMIs' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class CreateFeeAccountDto {
  @ApiProperty()
  @IsUUID()
  feePlanId: string;

  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'EMI dates yahan se ginni hain. Default: enrollment ki date',
  })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  scheduleFrom?: string;
}

export const FEE_ACCOUNT_STATUSES = ['open', 'settled', 'refunded', 'cancelled'] as const;

export class FeeAccountListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  studentId?: string;

  @ApiPropertyOptional({ enum: FEE_ACCOUNT_STATUSES })
  @IsOptional()
  @IsIn(FEE_ACCOUNT_STATUSES)
  status?: (typeof FEE_ACCOUNT_STATUSES)[number];

  @ApiPropertyOptional({ description: 'true = sirf jinki koi EMI overdue hai' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  overdue?: boolean;
}

export const DUE_WINDOWS = ['today', 'week', 'month', 'overdue'] as const;
export type DueWindow = (typeof DUE_WINDOWS)[number];

export class DuesQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    enum: DUE_WINDOWS,
    default: 'week',
    description: 'today = aaj · week = agle 7 din · month = agle 30 din · overdue = beet chuki',
  })
  @IsOptional()
  @IsIn(DUE_WINDOWS)
  window: DueWindow = 'week';
}

export class BranchFilterDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class DiscountListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['pending', 'approved', 'rejected'] })
  @IsOptional()
  @IsIn(['pending', 'approved', 'rejected'])
  status?: 'pending' | 'approved' | 'rejected';
}
