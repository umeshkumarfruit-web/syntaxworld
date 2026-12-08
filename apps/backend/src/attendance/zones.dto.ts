import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
} from 'class-validator';

export const ZONE_AUDIENCES = ['students', 'staff', 'both'] as const;
/**
 * 50 m se chhota zone nahi: building ke andar phone ka GPS aam taur par 20-50 m galat hota hai,
 * chhote zone mein asli log bhi bahar dikhte the.
 */
export const ZONE_MIN_RADIUS_M = 50;
export const ZONE_MAX_RADIUS_M = 5000;

export class ZoneListQueryDto {
  @ApiPropertyOptional({ description: 'Ek branch ke zones (na do toh scope ki saari)' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class CreateZoneDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty({ example: 'Main building' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 80)
  name: string;

  @ApiProperty({ example: 28.6304 })
  @Type(() => Number)
  @IsLatitude()
  latitude: number;

  @ApiProperty({ example: 77.2177 })
  @Type(() => Number)
  @IsLongitude()
  longitude: number;

  @ApiProperty({
    example: 100,
    description: 'Range (meter): itni doori tak attendance lag sakti hai',
  })
  @Type(() => Number)
  @IsInt()
  @Min(ZONE_MIN_RADIUS_M)
  @Max(ZONE_MAX_RADIUS_M)
  radiusM: number;

  @ApiProperty({ enum: ZONE_AUDIENCES, description: 'students / staff (trainer) / both' })
  @IsIn(ZONE_AUDIENCES)
  appliesTo: (typeof ZONE_AUDIENCES)[number];

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** branchId badla nahi ja sakta */
export class UpdateZoneDto extends PartialType(CreateZoneDto) {}
