import { FinanceExportService } from './finance-export.service';
import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogsController, ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/** Dashboard stats, reports aur audit log viewer (sirf padhna) */
@Module({
  imports: [AttendanceModule],
  controllers: [ReportsController, AuditLogsController],
  providers: [ReportsService, AuditLogsService, FinanceExportService],
})
export class ReportsModule {}
