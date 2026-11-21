import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { AuditLogsService } from './audit-logs.service';
import {
  AuditListQueryDto,
  BranchScopeQueryDto,
  DateRangeQueryDto,
  TrendsQueryDto,
} from './reports.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @RequirePermissions('dashboard.read')
  @Get('overview')
  @ApiOperation({
    summary:
      'Dashboard counts (scope ke andar). finance sirf reports.finance par; attendance abhi null',
  })
  async overview(@CurrentUser() ctx: AccessContext, @Query() q: BranchScopeQueryDto) {
    return { data: await this.reports.overview(ctx, q.branchId) };
  }

  @RequirePermissions('dashboard.read')
  @Get('trends')
  @ApiOperation({ summary: '?months=6&branchId. Mahine-wise admissions, enrollments, collection' })
  async trends(@CurrentUser() ctx: AccessContext, @Query() q: TrendsQueryDto) {
    return { data: await this.reports.trends(ctx, q.months, q.branchId) };
  }

  @RequirePermissions('reports.academic')
  @Get('branches')
  @ApiOperation({ summary: '?from&to. Branch-wise students, admissions, trainers, collection' })
  async branches(@CurrentUser() ctx: AccessContext, @Query() q: DateRangeQueryDto) {
    return { data: await this.reports.branchSummary(ctx, q.from, q.to) };
  }

  @RequirePermissions('reports.finance')
  @Get('finance')
  @ApiOperation({
    summary: '?from&to&branchId. Collection (mode/branch/month), refunds, discounts, EMI, pending',
  })
  async finance(@CurrentUser() ctx: AccessContext, @Query() q: DateRangeQueryDto) {
    return { data: await this.reports.finance(ctx, q.from, q.to, q.branchId) };
  }

  @RequirePermissions('reports.academic')
  @Get('academic')
  @ApiOperation({ summary: '?branchId. Course enrollment, batch capacity' })
  async academic(@CurrentUser() ctx: AccessContext, @Query() q: BranchScopeQueryDto) {
    return { data: await this.reports.academic(ctx, q.branchId) };
  }
}

@ApiTags('Reports')
@ApiBearerAuth('access-token')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly logs: AuditLogsService) {}

  @RequirePermissions('audit.read')
  @Get()
  @ApiOperation({
    summary: '?branchId&actorUserId&action&entityType&entityId&from&to. Secrets redacted',
  })
  list(@CurrentUser() ctx: AccessContext, @Query() q: AuditListQueryDto) {
    return this.logs.list(ctx, q);
  }
}
