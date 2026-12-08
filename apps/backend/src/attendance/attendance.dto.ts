import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const STUDENT_STATUSES = ['present', 'absent', 'late', 'excused'] as const;
export type StudentStatus = (typeof STUDENT_STATUSES)[number];

class DateOpt {
  @ApiPropertyOptional({
    example: '2026-11-22',
    description: 'Institute timezone ka din (default aaj)',
  })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  date?: string;
}

export class AttendanceRecordDto {
  @ApiProperty()
  @IsUUID()
  studentId: string;

  @ApiProperty({ enum: STUDENT_STATUSES })
  @IsIn(STUDENT_STATUSES)
  status: StudentStatus;
}

export class MarkAttendanceDto extends DateOpt {
  @ApiProperty()
  @IsUUID()
  batchId: string;

  @ApiPropertyOptional({
    example: '07:00',
    description: 'Class ka start time (default batch schedule)',
  })
  @IsOptional()
  @Matches(TIME_RE)
  startsAt?: string;

  @ApiProperty({ type: [AttendanceRecordDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AttendanceRecordDto)
  records: AttendanceRecordDto[];
}

export class CorrectStudentAttendanceDto {
  @ApiProperty({ enum: STUDENT_STATUSES })
  @IsIn(STUDENT_STATUSES)
  status: StudentStatus;

  @ApiProperty({ description: 'Correction ka reason (audit mein jata hai)' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class SessionListQueryDto extends PageQueryDto {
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
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  to?: string;
}

export class DailyQueryDto extends DateOpt {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class RangeQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ description: 'Default: is mahine ki 1 tareekh' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: 'Default: aaj' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  to?: string;
}

export class MonthQueryDto {
  @ApiProperty({ example: '2026-11' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CheckInDto {
  @ApiPropertyOptional({ description: 'Sirf check-in/out ke waqt; continuous tracking nahi' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(100000)
  accuracyM?: number;

  @ApiPropertyOptional({ description: 'Phone ne bataya ki location nakli (mock / fake GPS app) hai' })
  @IsOptional()
  @IsBoolean()
  mocked?: boolean;

  @ApiPropertyOptional({
    description: 'Phone ka time (sirf drift check ke liye; record server time ka)',
  })
  @IsOptional()
  @IsISO8601()
  clientTime?: string;

  @ApiPropertyOptional({ description: 'Ek se zyada branch ho tab' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ManualStaffAttendanceDto {
  @ApiProperty()
  @IsUUID()
  staffId: string;

  @ApiProperty({ example: '2026-11-22' })
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  date: string;

  @ApiProperty({ example: '09:05' })
  @Matches(TIME_RE)
  checkIn: string;

  @ApiPropertyOptional({ example: '17:30' })
  @IsOptional()
  @Matches(TIME_RE)
  checkOut?: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class CorrectStaffAttendanceDto {
  @ApiPropertyOptional({ example: '09:05' })
  @IsOptional()
  @Matches(TIME_RE)
  checkIn?: string;

  @ApiPropertyOptional({ example: '17:30' })
  @IsOptional()
  @Matches(TIME_RE)
  checkOut?: string;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

/** Student branch par pahunch kar app se khud attendance. Location zaroori (sirf isi waqt). */
export class StudentCheckInDto {
  @ApiProperty()
  @IsUUID()
  batchId: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-180)
  @Max(180)
  lng: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  @Max(100000)
  accuracyM?: number;

  @ApiPropertyOptional({ description: 'Phone ne bataya ki location nakli (mock / fake GPS app) hai' })
  @IsOptional()
  @IsBoolean()
  mocked?: boolean;

  @ApiPropertyOptional({ description: 'Phone ka time (sirf drift check ke liye)' })
  @IsOptional()
  @IsISO8601()
  clientTime?: string;
}
