import { Module } from '@nestjs/common';
import { ExpensesService } from './expenses.service';
import { HolidaysAnnouncementsService } from './holidays-announcements.service';
import {
  AnnouncementsController,
  ExpensesController,
  HolidaysController,
} from './operations.controller';

@Module({
  controllers: [HolidaysController, AnnouncementsController, ExpensesController],
  providers: [HolidaysAnnouncementsService, ExpensesService],
  exports: [HolidaysAnnouncementsService],
})
export class OperationsModule {}
