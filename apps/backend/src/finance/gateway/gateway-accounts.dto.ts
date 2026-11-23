import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';

const KEY_ID_RE = /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/;
const SECRET_RE = /^[\x21-\x7e]{16,100}$/; // printable, no spaces
const WEBHOOK_SECRET_RE = /^[\x21-\x7e]{12,100}$/;

export class GatewayAccountQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ enum: ['draft', 'verified', 'active', 'disabled', 'error'] })
  @IsOptional()
  @IsIn(['draft', 'verified', 'active', 'disabled', 'error'])
  status?: 'draft' | 'verified' | 'active' | 'disabled' | 'error';
}

export class CreateGatewayAccountDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty({
    enum: ['test', 'live'],
    description: 'Live needs Super Admin and PAYMENTS_LIVE_ENABLED',
  })
  @IsIn(['test', 'live'])
  env: 'test' | 'live';

  @ApiProperty({
    example: 'rzp_test_AbCdEf123456',
    description: 'Public Key ID from the Razorpay dashboard',
  })
  @Matches(KEY_ID_RE, { message: 'keyId must look like rzp_test_... or rzp_live_...' })
  keyId: string;

  @ApiProperty({ writeOnly: true, description: 'Key Secret. Stored encrypted, never returned.' })
  @Matches(SECRET_RE, { message: 'keySecret must be 16-100 characters without spaces' })
  keySecret: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'Webhook secret set in Razorpay Dashboard → Webhooks. Required before activation.',
  })
  @IsOptional()
  @Matches(WEBHOOK_SECRET_RE, { message: 'webhookSecret must be 12-100 characters without spaces' })
  webhookSecret?: string;

  @ApiPropertyOptional({ example: 'Syntax Delhi - Razorpay' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;

  @ApiPropertyOptional({ description: 'Razorpay Merchant ID (for your reference)' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  merchantRef?: string;
}

export class UpdateGatewayAccountDto {
  @ApiPropertyOptional({ description: 'Send together with keySecret' })
  @IsOptional()
  @Matches(KEY_ID_RE, { message: 'keyId must look like rzp_test_... or rzp_live_...' })
  keyId?: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'New Key Secret (rotation). Verified before saving.',
  })
  @IsOptional()
  @Matches(SECRET_RE, { message: 'keySecret must be 16-100 characters without spaces' })
  keySecret?: string;

  @ApiPropertyOptional({
    writeOnly: true,
    description: 'New webhook secret. The previous one stays valid for 24 hours.',
  })
  @IsOptional()
  @Matches(WEBHOOK_SECRET_RE, { message: 'webhookSecret must be 12-100 characters without spaces' })
  webhookSecret?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  displayName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  merchantRef?: string;

  @ApiProperty({ description: 'Why the change is being made (audited)' })
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}

export class DisableGatewayAccountDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason: string;
}
