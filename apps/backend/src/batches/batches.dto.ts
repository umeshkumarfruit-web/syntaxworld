import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;
export const BATCH_STATUSES = ['upcoming', 'running', 'completed', 'cancelled'] as const;
export type BatchStatusKey = (typeof BATCH_STATUSES)[number];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ScheduleDto {
  @ApiProperty({ example: ['MON', 'WED', 'FRI'], enum: WEEKDAYS, isArray: true })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsIn(WEEKDAYS, { each: true })
  days: (typeof WEEKDAYS)[number][];

  @ApiProperty({ example: '07:00' })
  @Matches(HHMM, { message: 'start must be HH:MM (24h)' })
  start: string;

  @ApiProperty({ example: '09:00' })
  @Matches(HHMM, { message: 'end must be HH:MM (24h)' })
  end: string;
}

export class CreateBatchDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional({
    example: 'JEE-01',
    description: 'Optional. Khali = auto: pehle course ka code + branch mein agla number (JEE-01, JEE-02)',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value))
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9-]{2,20}$/)
  code?: string;

  @ApiProperty({ example: 'JEE Morning Batch' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiProperty({ example: '2026-12-01' })
  @IsDateString({ strict: true })
  startDate: string;

  @ApiPropertyOptional({ example: '2027-05-31' })
  @IsOptional()
  @IsDateString({ strict: true })
  endDate?: string;

  @ApiPropertyOptional({ example: 40 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  capacity?: number;

  @ApiPropertyOptional({ type: ScheduleDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ScheduleDto)
  schedule?: ScheduleDto;

  @ApiPropertyOptional({ type: [String], description: 'Is batch mein padhaye jaane wale courses' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  courseIds?: string[];
}

export class UpdateBatchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  endDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  capacity?: number;

  @ApiPropertyOptional({ type: ScheduleDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ScheduleDto)
  schedule?: ScheduleDto;

  @ApiPropertyOptional({ enum: BATCH_STATUSES })
  @IsOptional()
  @IsIn(BATCH_STATUSES)
  status?: BatchStatusKey;

  @ApiPropertyOptional({ type: [String], description: 'Poori list replace hoti hai' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  courseIds?: string[];

  @ApiPropertyOptional({
    description: 'Student app se seedha kharid (poori fees online, turant enrollment)',
  })
  @IsOptional()
  @IsBoolean()
  onlineAdmission?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Online admission ki keemat: is batch ke course ka active fee plan (poora total)',
  })
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  onlineFeePlanId?: string | null;
}

export class BatchListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: BATCH_STATUSES })
  @IsOptional()
  @IsIn(BATCH_STATUSES)
  status?: BatchStatusKey;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

export class AssignTrainerDto {
  @ApiProperty({ description: 'Trainer ka user id (usi branch ka trainer role zaroori)' })
  @IsUUID()
  trainerId: string;

  @ApiPropertyOptional({ description: 'Kis course ke liye (batch ke courses mein se)' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ example: '2026-12-01', description: 'Default: aaj' })
  @IsOptional()
  @IsDateString({ strict: true })
  fromDate?: string;
}
