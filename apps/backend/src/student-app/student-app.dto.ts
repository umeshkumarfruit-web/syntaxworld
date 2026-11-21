import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { DATE_RE, STUDENT_STATUSES, type StudentStatus } from '../attendance/attendance.dto';
import { PageQueryDto } from '../common/pagination';
import { DiscountInputDto } from '../fees/fees.dto';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;
export type RequestStatusKey = (typeof REQUEST_STATUSES)[number];

export class PublicBranchesQueryDto {
  @ApiProperty({ example: 'syntax-world' })
  @IsString()
  @Length(2, 60)
  @Matches(SLUG)
  instituteSlug: string;
}

export class MyAttendanceQueryDto {
  @ApiPropertyOptional({ description: 'Default: first day of the current month' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ description: 'Default: today' })
  @IsOptional()
  @Matches(DATE_RE)
  @IsISO8601({ strict: true })
  to?: string;
}

export class CreateAdmissionRequestDto {
  @ApiProperty()
  @IsUUID()
  courseId: string;

  @ApiPropertyOptional({ description: 'Preferred batch (from GET /me/courses/:id/batches)' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateCorrectionRequestDto {
  @ApiProperty()
  @IsUUID()
  sessionId: string;

  @ApiProperty({ enum: STUDENT_STATUSES })
  @IsIn(STUDENT_STATUSES)
  requestedStatus: StudentStatus;

  @ApiProperty({ description: 'Why the record is wrong' })
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  reason: string;
}

export class RequestListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: REQUEST_STATUSES })
  @IsOptional()
  @IsIn(REQUEST_STATUSES)
  status?: RequestStatusKey;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ApproveAdmissionDto {
  @ApiPropertyOptional({ description: 'Required when the request has no batch; may override it' })
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ description: 'Creates the fee account + EMI schedule' })
  @IsOptional()
  @IsUUID()
  feePlanId?: string;

  @ApiPropertyOptional({ type: DiscountInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountInputDto)
  discount?: DiscountInputDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class DecisionNoteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RejectDto {
  @ApiProperty({ description: 'Reason shown to the student' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  note: string;
}
