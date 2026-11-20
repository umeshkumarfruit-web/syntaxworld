import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export class CreateBranchDto {
  @ApiProperty({
    example: 'BR02',
    description: '2-10 capital letters/numbers, institute mein unique',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @IsString()
  @Matches(/^[A-Z0-9]{2,10}$/, { message: 'code must be 2-10 letters or numbers (e.g. BR02)' })
  code: string;

  @ApiProperty({ example: 'Laxmi Nagar' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 -]{8,20}$/)
  phone?: string;

  @ApiPropertyOptional({ example: 28.6304 })
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  latitude?: number;

  @ApiPropertyOptional({ example: 77.2177 })
  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  longitude?: number;

  @ApiPropertyOptional({ example: 100, description: 'Attendance geofence (meter)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(20)
  @Max(2000)
  geofenceRadiusM?: number;
}

export class UpdateBranchDto extends PartialType(CreateBranchDto) {
  @ApiPropertyOptional({ description: 'false = branch band (login scope bhi band)' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class BranchListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'true/false' })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isActive?: boolean;
}
