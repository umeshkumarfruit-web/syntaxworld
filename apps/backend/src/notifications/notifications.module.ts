import { Global, Module } from '@nestjs/common';
import { NotificationEventsController, NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/** Global: koi bhi module (fees, refunds...) notification bana sake */
@Global()
@Module({
  controllers: [NotificationsController, NotificationEventsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
