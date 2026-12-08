import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';
import type {
  NotificationCategory,
  NotificationChannel,
  NotificationEventStatus,
} from '../generated/prisma/client';
import { TEMPLATE_KEYS, type TemplateKey } from './notification-templates';

export class NotificationListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'true = sirf unread' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unread?: boolean;
}

export class PreferenceItemDto {
  @ApiProperty({ enum: ['in_app', 'push', 'sms', 'email'] })
  @IsIn(['in_app', 'push', 'sms', 'email'])
  channel: NotificationChannel;

  @ApiProperty({ enum: ['fees', 'finance', 'academics', 'attendance', 'announcements'] })
  @IsIn(['fees', 'finance', 'academics', 'attendance', 'announcements'])
  category: NotificationCategory;

  @ApiProperty()
  @IsBoolean()
  enabled: boolean;
}

export class SetPreferencesDto {
  @ApiProperty({ type: [PreferenceItemDto] })
  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => PreferenceItemDto)
  items: PreferenceItemDto[];
}

/** GET /notifications/events (delivery log) */
export class NotificationEventQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ example: 'payment.success' })
  @IsOptional()
  @IsIn(TEMPLATE_KEYS)
  template?: TemplateKey;

  @ApiPropertyOptional({ enum: ['delivered', 'no_recipients', 'failed'] })
  @IsOptional()
  @IsIn(['delivered', 'no_recipients', 'failed'])
  status?: NotificationEventStatus;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({ example: '2026-11-30' })
  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;
}

/** Phone ka FCM token (app login ke baad bhejti hai) */
export class PushTokenDto {
  @ApiProperty({ description: 'Firebase Cloud Messaging registration token' })
  @IsString()
  @Length(20, 500)
  token: string;
}
