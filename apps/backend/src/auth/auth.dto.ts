import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsUUID,
  MinLength,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { GENDERS, GuardianDto } from '../students/students.dto';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class DeviceInfoDto {
  @ApiProperty({ example: 'b2f1c0e4-android-id' })
  @IsString()
  @Length(8, 128)
  deviceUid: string;

  @ApiProperty({ enum: ['android', 'web'] })
  @IsIn(['android', 'web'])
  platform: 'android' | 'web';

  @ApiPropertyOptional({ example: 'Redmi Note 13' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  model?: string;
}

/** Mobile app login types (staff panels log in without loginAs) */
export const LOGIN_AS = ['student', 'trainer'] as const;

export class LoginDto {
  @ApiProperty({ example: 'syntax-world' })
  @IsString()
  @Length(2, 60)
  @Matches(SLUG, { message: 'instituteSlug must be lowercase letters, numbers and dashes' })
  instituteSlug: string;

  @ApiProperty({ description: 'Email ya mobile number', example: 'admin@example.com' })
  @IsString()
  @Length(3, 254)
  identifier: string;

  @ApiProperty({ example: '********' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ type: DeviceInfoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DeviceInfoDto)
  device?: DeviceInfoDto;

  @ApiPropertyOptional({
    enum: LOGIN_AS,
    description: 'Mobile app: account type chosen on the login screen. Mismatch -> 403 WRONG_ACCOUNT_TYPE (no session).',
  })
  @IsOptional()
  @IsIn(LOGIN_AS)
  loginAs?: (typeof LOGIN_AS)[number];
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  refreshToken: string;
}

export class RegisterDto {
  @ApiProperty({ example: 'syntax-world' })
  @IsString()
  @Length(2, 60)
  @Matches(SLUG)
  instituteSlug: string;

  @ApiPropertyOptional({ example: 'student@example.com' })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 -]{10,16}$/, { message: 'phone must be a valid mobile number' })
  phone?: string;

  @ApiProperty({ description: 'Kam se kam 10 characters, letter + number' })
  @IsString()
  @Length(10, 128)
  password: string;

  // ---- Optional student profile (mobile app). fullName + branchId together create the
  // student profile and backend-generated Student ID immediately (admission still pending).
  @ApiPropertyOptional({ example: 'Rahul Singh' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional({ description: 'Home branch (from GET /public/branches)' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: '2008-05-14' })
  @IsOptional()
  @IsDateString({ strict: true })
  dob?: string;

  @ApiPropertyOptional({ enum: GENDERS })
  @IsOptional()
  @IsIn(GENDERS)
  gender?: (typeof GENDERS)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ type: GuardianDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GuardianDto)
  guardian?: GuardianDto;
}
export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword: string;

  @ApiProperty({ description: 'Kam se kam 10 characters, letter + number' })
  @IsString()
  @Length(10, 128)
  newPassword: string;
}

export class ForgotPasswordDto {
  @ApiProperty({ example: 'syntax-world' })
  @IsString()
  @Length(2, 60)
  @Matches(SLUG)
  instituteSlug: string;

  @ApiProperty()
  @IsString()
  @Length(3, 254)
  identifier: string;
}

export class ResetPasswordDto {
  @ApiProperty({ description: 'forgot-password se mila token' })
  @IsString()
  @Length(20, 1000)
  token: string;

  @ApiProperty({ description: 'Kam se kam 10 characters, letter + number' })
  @IsString()
  @Length(10, 128)
  newPassword: string;
}

export class TokenPairDto {
  @ApiProperty() accessToken: string;
  @ApiProperty() refreshToken: string;
  @ApiProperty({ example: 'Bearer' }) tokenType: 'Bearer';
  @ApiProperty({ description: 'Access token kitne second chalega', example: 900 })
  expiresIn: number;
}
