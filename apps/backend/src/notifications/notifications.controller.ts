import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Delete,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import {
  NotificationEventQueryDto,
  NotificationListQueryDto,
  PushTokenDto,
  SetPreferencesDto,
} from './notifications.dto';
import { NotificationsService } from './notifications.service';
import { PushService } from './push/push.service';

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller('me')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly push: PushService,
  ) {}

  @AnyAuthenticated()
  @Post('push-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mobile app: register this phone for lock-screen push (FCM)' })
  async pushToken(@CurrentUser() ctx: AccessContext, @Body() dto: PushTokenDto) {
    return { data: await this.push.register(ctx, dto.token) };
  }

  @AnyAuthenticated()
  @Delete('push-token')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Mobile app logout: stop push on this phone' })
  async removePushToken(@CurrentUser() ctx: AccessContext) {
    await this.push.unregister(ctx);
  }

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

@ApiTags('Notifications')
@ApiBearerAuth('access-token')
@Controller('notifications')
export class NotificationEventsController {
  constructor(private readonly notifications: NotificationsService) {}

  @RequirePermissions('notifications.logs.read')
  @Get('events')
  @ApiOperation({
    summary:
      'Delivery log: ?branchId&template&status&from&to. SA saari branches, BA sirf apni branch',
  })
  events(@CurrentUser() ctx: AccessContext, @Query() q: NotificationEventQueryDto) {
    return this.notifications.events(ctx, q);
  }
}
