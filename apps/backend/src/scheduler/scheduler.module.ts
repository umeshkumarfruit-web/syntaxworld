import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { OperationsModule } from '../operations/operations.module';
import { JobRunner } from './job-runner.service';
import { RemindersService } from './reminders.service';
import { SystemController } from './system.controller';

/** Phase 10: in-process cron (`@nestjs/schedule`). SCHEDULER_ENABLED=false par jobs nahi chalte */
@Module({
  imports: [ScheduleModule.forRoot(), OperationsModule],
  controllers: [SystemController],
  providers: [JobRunner, RemindersService],
  exports: [JobRunner, RemindersService],
})
export class SchedulerModule {}
