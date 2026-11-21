import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { DiscountInputDto } from '../fees/fees.dto';
import { PageQueryDto } from '../common/pagination';

export class CreateEnrollmentDto {
  @ApiProperty()
  @IsUUID()
  studentId: string;

  @ApiProperty()
  @IsUUID()
  batchId: string;

  @ApiPropertyOptional({
    description:
      'Batch ke course ka fee plan. Diya ho toh usi transaction mein fee account + EMI banta hai',
  })
  @IsOptional()
  @IsUUID()
  feePlanId?: string;

  @ApiPropertyOptional({
    type: DiscountInputDto,
    description:
      'feePlanId ke saath hi. Limit se zyada ho toh 422 (baad mein approval ke liye bhejein)',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountInputDto)
  discount?: DiscountInputDto;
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
