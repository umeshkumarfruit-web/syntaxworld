import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { AcademicModule } from '../batches/academic.module';
import {
  PublicController,
  StudentMeController,
  StudentRequestsController,
} from './student-app.controller';
import { StudentAppService } from './student-app.service';

/** Phase 6: student mobile app APIs + admin review of student requests */
@Module({
  imports: [AcademicModule, AttendanceModule],
  controllers: [PublicController, StudentMeController, StudentRequestsController],
  providers: [StudentAppService],
})
export class StudentAppModule {}
