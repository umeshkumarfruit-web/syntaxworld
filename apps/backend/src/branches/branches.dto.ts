import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  ValidateIf,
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

  @ApiPropertyOptional({
    example: 'Rohit Classes',
    description:
      'Branch ka apna naam - Branch Admin panel mein institute naam ki jagah. null = hatao',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  brandName?: string | null;

  @ApiPropertyOptional({ example: '#E11D48', description: 'Theme color (hex). null = default' })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() || null : value,
  )
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @Matches(/^#[0-9A-F]{6}$/, { message: 'brandColor must be a hex color like #E11D48' })
  brandColor?: string | null;

  @ApiPropertyOptional({ description: 'Uploaded image file id (POST /files). null = logo hatao' })
  @ValidateIf((_o, v) => v !== null && v !== undefined)
  @IsUUID()
  logoFileId?: string | null;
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

/** Branch Admin apni branch ke liye: naam, address, phone, branding. Code / active SA ka kaam. */
export class UpdateBranchProfileDto extends PartialType(
  PickType(CreateBranchDto, [
    'name',
    'address',
    'phone',
    'brandName',
    'logoFileId',
    'brandColor',
  ] as const),
) {}
