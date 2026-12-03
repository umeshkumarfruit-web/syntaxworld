import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/** Admin ka login (email / phone / naam) badalna */
export class UpdateAdminLoginDto {
  @ApiPropertyOptional({ example: 'admin@syntaxworld.in' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ example: '+919876543210', description: 'E.164; khaali string = hatao' })
  @IsOptional()
  @Transform(trim)
  @Matches(/^(\+[1-9]\d{7,13})?$/, { message: 'phone must look like +919876543210' })
  phone?: string;

  @ApiPropertyOptional({ example: 'Rahul Sharma' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;
}

/** Naya Super Admin (sab branches). Password khaali = strong random (sirf ek baar dikhega) */
export class CreateSuperAdminDto {
  @ApiProperty({ example: 'owner@syntaxworld.in' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @Transform(trim)
  @Matches(/^(\+[1-9]\d{7,13})?$/, { message: 'phone must look like +919876543210' })
  phone?: string;

  @ApiPropertyOptional({ description: 'Khaali = auto-generate' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;
}

/** Naya password: diya to wahi, warna strong random banega (sirf ek baar dikhega) */
export class SetAdminPasswordDto {
  @ApiPropertyOptional({ description: 'Khaali = auto-generate' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  password?: string;
}

export class SetAdminStatusDto {
  @ApiProperty({ enum: ['active', 'blocked'] })
  @IsIn(['active', 'blocked'])
  status: 'active' | 'blocked';
}

/** Hamesha ke liye delete: galti se na ho, isliye "DELETE" likhna zaroori */
export class PurgeConfirmDto {
  @ApiProperty({ example: 'DELETE' })
  @IsIn(['DELETE'], { message: 'type DELETE to confirm' })
  confirm: 'DELETE';
}
