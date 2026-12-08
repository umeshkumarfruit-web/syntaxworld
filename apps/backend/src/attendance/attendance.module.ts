import { Module } from '@nestjs/common';
import { StudentsModule } from '../students/students.module';
import { AttendanceController } from './attendance.controller';
import { AttendanceService } from './attendance.service';
import { AttendanceZonesController } from './zones.controller';
import { AttendanceZonesService } from './zones.service';

@Module({
  imports: [StudentsModule],
  controllers: [AttendanceController, AttendanceZonesController],
  providers: [AttendanceService, AttendanceZonesService],
  exports: [AttendanceService],
})
export class AttendanceModule {}
