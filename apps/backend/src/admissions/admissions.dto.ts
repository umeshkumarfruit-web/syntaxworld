import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsISO8601, IsOptional, IsUUID, Matches, ValidateNested } from 'class-validator';
import { DiscountInputDto } from '../fees/fees.dto';
import { CreatePaymentDto } from '../fees/payments.dto';
import { CreateStudentDto } from '../students/students.dto';

/** Home branch client se nahi: batch ki branch hi student ki branch (server decide karta hai) */
export class AdmissionStudentDto extends OmitType(CreateStudentDto, [
  'branchId',
  'existingUserId',
] as const) {}

export class AdmissionPaymentDto extends OmitType(CreatePaymentDto, ['feeAccountId'] as const) {}

export class CreateAdmissionDto {
  @ApiProperty({ type: AdmissionStudentDto })
  @ValidateNested()
  @Type(() => AdmissionStudentDto)
  student: AdmissionStudentDto;

  @ApiProperty()
  @IsUUID()
  batchId: string;

  @ApiPropertyOptional({ description: 'Fee plan (payment ya discount ke liye zaroori)' })
  @IsOptional()
  @IsUUID()
  feePlanId?: string;

  @ApiPropertyOptional({ type: DiscountInputDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DiscountInputDto)
  discount?: DiscountInputDto;

  @ApiPropertyOptional({ example: '2026-11-22', description: 'Default aaj; 60 din purani tak' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  admissionDate?: string;

  @ApiPropertyOptional({ type: AdmissionPaymentDto, description: 'Pehli payment (agar li)' })
  @IsOptional()
  @ValidateNested()
  @Type(() => AdmissionPaymentDto)
  payment?: AdmissionPaymentDto;

  @ApiPropertyOptional({
    description: 'Same naam + DOB wala student branch mein hai, phir bhi banana hai',
  })
  @IsOptional()
  @IsBoolean()
  confirmDuplicate?: boolean;
}
