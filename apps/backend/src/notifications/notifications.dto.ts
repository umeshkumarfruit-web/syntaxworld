import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../common/pagination';
import type { NotificationCategory, NotificationChannel } from '../generated/prisma/client';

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

  @ApiProperty({ enum: ['fees', 'academics', 'attendance', 'announcements'] })
  @IsIn(['fees', 'academics', 'attendance', 'announcements'])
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
