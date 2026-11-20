import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class CreateEnrollmentDto {
  @ApiProperty()
  @IsUUID()
  studentId: string;

  @ApiProperty()
  @IsUUID()
  batchId: string;
}

export class EnrollmentListQueryDto extends PageQueryDto {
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

  @ApiPropertyOptional({ enum: ['active', 'completed', 'dropped'] })
  @IsOptional()
  @IsIn(['active', 'completed', 'dropped'])
  status?: 'active' | 'completed' | 'dropped';
}

export class EnrollmentStatusDto {
  @ApiProperty({ enum: ['dropped', 'completed'] })
  @IsIn(['dropped', 'completed'])
  status: 'dropped' | 'completed';

  @ApiPropertyOptional({ example: 'Shifted to another city' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
