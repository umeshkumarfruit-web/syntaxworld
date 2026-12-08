import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';

const PHONE = /^\+?[0-9 -]{10,16}$/;
const lower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const GENDERS = ['male', 'female', 'other'] as const;
export const RELATIONS = ['father', 'mother', 'guardian', 'other'] as const;
export const DOC_TYPES = [
  'photo',
  'aadhaar',
  'id_proof',
  'marksheet',
  'transfer_certificate',
  'birth_certificate',
  'other',
] as const;
export const VERIFY_STATUSES = ['pending', 'verified', 'rejected'] as const;

export class GuardianDto {
  @ApiProperty({ example: 'Ramesh Kumar' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @ApiProperty({ example: '+919876543210' })
  @IsString()
  @Matches(PHONE)
  phone: string;

  @ApiProperty({ enum: RELATIONS })
  @IsIn(RELATIONS)
  relation: (typeof RELATIONS)[number];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}

export class CreateStudentDto {
  @ApiProperty({ description: 'Home branch (isi se Student ID banegi: STU-BR01-2026-00042)' })
  @IsUUID()
  branchId: string;

  @ApiProperty({ example: 'Aman Verma' })
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName: string;

  @ApiPropertyOptional({
    description:
      'Khud register kar chuke student ka user id (auth/register). Diya ho toh naya account nahi banega',
  })
  @IsOptional()
  @IsUUID()
  existingUserId?: string;

  @ApiPropertyOptional({ example: 'aman@example.com' })
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ example: '+919812345678', description: 'Email ya phone - ek zaroori' })
  @IsOptional()
  @IsString()
  @Matches(PHONE)
  phone?: string;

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

  @ApiPropertyOptional({ description: 'Passport size photo (POST /files se upload, image hi)' })
  @IsOptional()
  @IsUUID()
  photoFileId?: string;
}

export class UpdateStudentDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  fullName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(PHONE)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(lower)
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional()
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

  @ApiPropertyOptional({ description: 'Branch transfer (Student ID nahi badlegi)' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class StudentListQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  batchId?: string;

  @ApiPropertyOptional({ description: 'Is course ke kisi batch mein active enrollment' })
  @IsOptional()
  @IsUUID()
  courseId?: string;

  @ApiPropertyOptional({ description: 'Is trainer ke abhi assigned batch mein active enrollment' })
  @IsOptional()
  @IsUUID()
  trainerId?: string;

  @ApiPropertyOptional({
    enum: ['active', 'inactive'],
    description: 'active = koi active enrollment hai',
  })
  @IsOptional()
  @IsIn(['active', 'inactive'])
  status?: 'active' | 'inactive';

  @ApiPropertyOptional({ description: 'Admission (registration) date se: YYYY-MM-DD' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ description: 'Admission date tak: YYYY-MM-DD' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}

export class AddDocumentDto {
  @ApiProperty({ description: 'POST /files se mila id' })
  @IsUUID()
  fileId: string;

  @ApiProperty({ enum: DOC_TYPES })
  @IsIn(DOC_TYPES)
  docType: (typeof DOC_TYPES)[number];
}

/** Student app se: photo nahi (woh profile photo se badalti hai) */
export const SELF_DOC_TYPES = DOC_TYPES.filter((t) => t !== 'photo');

export class AddMyDocumentDto {
  @ApiProperty({ description: 'POST /files se mila id (khud upload ki hui file)' })
  @IsUUID()
  fileId: string;

  @ApiProperty({ enum: SELF_DOC_TYPES })
  @IsIn(SELF_DOC_TYPES)
  docType: (typeof SELF_DOC_TYPES)[number];
}

export class VerifyDocumentDto {
  @ApiProperty({
    enum: VERIFY_STATUSES,
    description: 'verified / rejected (pending = wapas jaanch mein)',
  })
  @IsIn(VERIFY_STATUSES)
  status: (typeof VERIFY_STATUSES)[number];

  @ApiPropertyOptional({ description: 'Reject par zaroori: kya galat hai' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class UpdateMyProfileDto {
  @ApiPropertyOptional({ description: 'Apni upload ki hui image (POST /files)' })
  @IsOptional()
  @IsUUID()
  photoFileId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;
}

export class PurgeStudentDto {
  @ApiProperty({
    description: 'Galti se delete na ho: student code dobara likho',
    example: 'STU-BR01-2026-00042',
  })
  @IsString()
  @MaxLength(30)
  confirmCode!: string;
}
