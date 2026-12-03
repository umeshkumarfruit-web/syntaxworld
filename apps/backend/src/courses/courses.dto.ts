import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export const COURSE_STATUSES = ['draft', 'published', 'archived'] as const;

export class CreateCourseDto {
  @ApiProperty({
    example: 'JEE26',
    description: '2-20 capital letters/numbers/-, institute mein unique',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9-]{2,20}$/)
  code: string;

  @ApiProperty({ example: 'JEE Main 2026 Full Course' })
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  title: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiProperty({ example: 45000, description: 'Rupees (2 decimal tak)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  baseFee: number;

  @ApiPropertyOptional({ example: 365 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays?: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  sellableOnline?: boolean;

  @ApiPropertyOptional({ enum: COURSE_STATUSES, default: 'draft' })
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: (typeof COURSE_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Image file id (POST /files)' })
  @IsOptional()
  @IsUUID()
  thumbnailId?: string;

  @ApiPropertyOptional({
    description:
      'Course kis branch ka. null/khaali = sab branches (sirf Super Admin). Branch Admin ka course hamesha uski branch ka',
  })
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @IsUUID()
  branchId?: string | null;
}

export class UpdateCourseDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  baseFee?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  durationDays?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  sellableOnline?: boolean;

  @ApiPropertyOptional({ enum: COURSE_STATUSES })
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: (typeof COURSE_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  thumbnailId?: string;

  @ApiPropertyOptional({
    description:
      'Course kis branch ka. null/khaali = sab branches (sirf Super Admin). Branch Admin ka course hamesha uski branch ka',
  })
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @IsUUID()
  branchId?: string | null;
}

export class CourseListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: COURSE_STATUSES })
  @IsOptional()
  @IsIn(COURSE_STATUSES)
  status?: (typeof COURSE_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  sellableOnline?: boolean;
}

export class AddModuleDto {
  @ApiProperty({ example: 'Kinematics' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  title: string;
}

export class ReorderModulesDto {
  @ApiProperty({ type: [String], description: 'Saare module ids, naye order mein' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  moduleIds: string[];
}
