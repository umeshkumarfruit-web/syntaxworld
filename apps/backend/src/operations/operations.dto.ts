import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

class RangeBase {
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

// ------------------------------------------------------------------ holidays
export class HolidayQueryDto extends RangeBase {}

export class CreateHolidayDto {
  @ApiProperty({ example: '2026-12-25' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  date: string;

  @ApiProperty({ example: 'Christmas' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title: string;

  @ApiPropertyOptional({ description: 'Khali = saari branches (sirf Super Admin)' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class UpdateHolidayDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  date?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  title?: string;
}

// ------------------------------------------------------------------ announcements
export const ANN_SCOPES = ['institute', 'branch', 'batch'] as const;
export const ANN_AUDIENCES = ['all', 'students', 'staff'] as const;

export class CreateAnnouncementDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(5000)
  body: string;

  @ApiProperty({ enum: ANN_SCOPES })
  @IsIn(ANN_SCOPES)
  scope: (typeof ANN_SCOPES)[number];

  @ApiPropertyOptional({ description: 'scope=branch par zaroori' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'scope=batch par zaroori' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ enum: ANN_AUDIENCES, default: 'all' })
  @IsOptional()
  @IsIn(ANN_AUDIENCES)
  audience?: (typeof ANN_AUDIENCES)[number];

  @ApiPropertyOptional({ description: 'Schedule (ISO time). Khali = abhi' })
  @IsOptional()
  @IsISO8601()
  publishAt?: string;
}

export class UpdateAnnouncementDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(5000)
  body?: string;

  @ApiPropertyOptional({ description: 'Sirf jab tak publish nahi hua' })
  @IsOptional()
  @IsISO8601()
  publishAt?: string;
}

export class AnnouncementQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ enum: ['published', 'scheduled'] })
  @IsOptional()
  @IsIn(['published', 'scheduled'])
  status?: 'published' | 'scheduled';
}

// ------------------------------------------------------------------ expenses
export const EXPENSE_CATEGORIES = [
  'rent',
  'electricity',
  'internet',
  'marketing',
  'maintenance',
  'stationery',
  'other',
] as const;

export class ExpenseQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: EXPENSE_CATEGORIES })
  @IsOptional()
  @IsIn(EXPENSE_CATEGORIES)
  category?: (typeof EXPENSE_CATEGORIES)[number];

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

export class CreateExpenseDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty({ enum: EXPENSE_CATEGORIES })
  @IsIn(EXPENSE_CATEGORIES)
  category: (typeof EXPENSE_CATEGORIES)[number];

  @ApiProperty({ example: 1500.5 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  amount: number;

  @ApiProperty({ example: '2026-11-20' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  spentOn: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ description: 'Bill ki file (POST /files se mila id)' })
  @IsOptional()
  @IsUUID()
  billFileId?: string;
}

export class UpdateExpenseDto {
  @ApiPropertyOptional({ enum: EXPENSE_CATEGORIES })
  @IsOptional()
  @IsIn(EXPENSE_CATEGORIES)
  category?: (typeof EXPENSE_CATEGORIES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  spentOn?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({ description: 'Badlav ka reason (audit)' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class VoidExpenseDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}
