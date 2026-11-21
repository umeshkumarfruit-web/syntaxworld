import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser } from '../common/decorators';
import { NotificationListQueryDto, SetPreferencesDto } from './notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller('me')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @AnyAuthenticated()
  @Get('notifications')
  @ApiOperation({ summary: '?unread=true. Meri notifications + unreadCount' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: NotificationListQueryDto) {
    return this.notifications.list(ctx, q);
  }

  @AnyAuthenticated()
  @Get('notifications/unread-count')
  async unread(@CurrentUser() ctx: AccessContext) {
    return { data: { unreadCount: await this.notifications.unreadCount(ctx) } };
  }

  @AnyAuthenticated()
  @Post('notifications/:id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  async read(@CurrentUser() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.notifications.markRead(ctx, id);
  }

  @AnyAuthenticated()
  @Post('notifications/read-all')
  @HttpCode(HttpStatus.OK)
  async readAll(@CurrentUser() ctx: AccessContext) {
    return { data: { updated: await this.notifications.markAllRead(ctx) } };
  }

  @AnyAuthenticated()
  @Get('notification-preferences')
  @ApiOperation({
    summary: 'Channel x category. delivered=false: channel abhi bhejta nahi (push/sms/email)',
  })
  async prefs(@CurrentUser() ctx: AccessContext) {
    return { data: await this.notifications.preferences(ctx) };
  }

  @AnyAuthenticated()
  @Put('notification-preferences')
  async setPrefs(@CurrentUser() ctx: AccessContext, @Body() dto: SetPreferencesDto) {
    return { data: await this.notifications.setPreferences(ctx, dto.items) };
  }
}
