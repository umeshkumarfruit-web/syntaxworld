import { Global, Module } from '@nestjs/common';
import { NotificationEventsController, NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { FcmClient } from './push/fcm.client';
import { PushService } from './push/push.service';

/** Global: koi bhi module (fees, refunds...) notification bana sake */
@Global()
@Module({
  controllers: [NotificationsController, NotificationEventsController],
  providers: [NotificationsService, PushService, FcmClient],
  exports: [NotificationsService, PushService],
})
export class NotificationsModule {}
