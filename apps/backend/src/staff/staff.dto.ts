import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

export const STAFF_TYPES = ['branch_admin', 'trainer', 'accountant'] as const;
export type StaffTypeKey = (typeof STAFF_TYPES)[number];

export class CreateStaffDto {
  @ApiProperty({ example: 'Priya Sharma' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiProperty({ example: 'priya@example.com', description: 'Login ke liye' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiPropertyOptional({ example: '+919876543210' })
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 -]{10,16}$/)
  phone?: string;

  @ApiProperty({ enum: STAFF_TYPES })
  @IsIn(STAFF_TYPES)
  staffType: StaffTypeKey;

  @ApiPropertyOptional({
    description:
      'Login password khud set karo (kam se kam 10 characters, letter + number). Khaali = system temporary password banayega',
  })
  @IsOptional()
  @IsString()
  @Length(10, 128)
  password?: string;

  @ApiProperty({ description: 'Kis branch ka staff' })
  @IsUUID()
  branchId: string;

  @ApiPropertyOptional({ example: 'Physics, Maths' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  subjects?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsDateString({ strict: true })
  joinedOn?: string;

  @ApiPropertyOptional({ example: 25000, description: 'Sirf Super Admin (salary.manage)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  monthlySalary?: number;
}

export class UpdateStaffDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\+?[0-9 -]{10,16}$/)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  subjects?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  joinedOn?: string;

  @ApiPropertyOptional({ description: 'Sirf Super Admin (salary.manage)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(10_000_000)
  monthlySalary?: number;
}

export class StaffListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: STAFF_TYPES })
  @IsOptional()
  @IsIn(STAFF_TYPES)
  staffType?: StaffTypeKey;

  @ApiPropertyOptional({ enum: ['active', 'blocked', 'invited'] })
  @IsOptional()
  @IsIn(['active', 'blocked', 'invited'])
  status?: 'active' | 'blocked' | 'invited';
}

export class SetStatusDto {
  @ApiProperty({ enum: ['active', 'blocked'] })
  @IsIn(['active', 'blocked'])
  status: 'active' | 'blocked';

  @ApiPropertyOptional({ example: 'Left the institute' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class AssignRoleDto {
  @ApiProperty({ description: 'roles list se id' })
  @IsUUID()
  roleId: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Branch Admin / Trainer: branch zaroori. Super Admin: null (saari branches)',
  })
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsUUID()
  branchId?: string | null;
}

/** Admin account delete: Super Admin ke WhatsApp wala OTP (trainer / accountant ke liye nahi chahiye) */
export class DeleteStaffBodyDto {
  @ApiPropertyOptional({ example: '123456' })
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'otp must be 6 digits' })
  otp?: string;
}

export class DeleteStaffQueryDto {
  @ApiPropertyOptional({ example: 'Left the institute', description: 'Audit log mein save' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
