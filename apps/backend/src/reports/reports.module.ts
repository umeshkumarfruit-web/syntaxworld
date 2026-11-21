import { Module } from '@nestjs/common';
import { AuditLogsService } from './audit-logs.service';
import { AuditLogsController, ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

/** Dashboard stats, reports aur audit log viewer (sirf padhna) */
@Module({
  controllers: [ReportsController, AuditLogsController],
  providers: [ReportsService, AuditLogsService],
})
export class ReportsModule {}
