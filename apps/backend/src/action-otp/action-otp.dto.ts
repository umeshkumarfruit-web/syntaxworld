import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

/** Delete ke saath WhatsApp wala 6-digit OTP */
export class OtpBodyDto {
  @ApiProperty({ example: '123456', description: 'Super Admin ke WhatsApp par aaya OTP' })
  @Matches(/^\d{6}$/, { message: 'otp must be 6 digits' })
  otp!: string;
}
