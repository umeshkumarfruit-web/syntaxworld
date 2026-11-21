import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class PlanInstallmentDto {
  @ApiProperty({ example: 1, description: '1, 2, 3 ... bina gap ke' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  seq: number;

  @ApiProperty({ example: 0, description: 'Enrollment date se kitne din baad due (0 = usi din)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(3650)
  dueAfterDays: number;

  @ApiProperty({ example: 8000 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  amount: number;
}

export class CreateFeePlanDto {
  @ApiProperty()
  @IsUUID()
  courseId: string;

  @ApiProperty({ example: '3 EMI' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @ApiProperty({ example: 24000, description: 'EMI ka total isi ke barabar hona chahiye' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  totalAmount: number;

  @ApiProperty({ type: [PlanInstallmentDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PlanInstallmentDto)
  installments: PlanInstallmentDto[];
}

/**
 * Plan badalne se pehle se enrolled students par asar nahi padta
 * (unka EMI schedule enrollment ke waqt copy ho chuka hai).
 */
export class UpdateFeePlanDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name?: string;

  @ApiPropertyOptional({ description: 'false = naye enrollments mein nahi dikhega' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'installments ke saath hi bhejna hai' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000)
  totalAmount?: number;

  @ApiPropertyOptional({ type: [PlanInstallmentDto] })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PlanInstallmentDto)
  installments?: PlanInstallmentDto[];
}

export class FeePlanListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isActive?: boolean;
}
