import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { StudentCheckInDto } from '../attendance/attendance.dto';
import { AttendanceService } from '../attendance/attendance.service';
import { AnyAuthenticated, CurrentUser, Public, RequirePermissions } from '../common/decorators';
import {
  ApproveAdmissionDto,
  CreateAdmissionRequestDto,
  CreateCorrectionRequestDto,
  DecisionNoteDto,
  MyAttendanceQueryDto,
  PublicBranchesQueryDto,
  RejectDto,
  RequestListQueryDto,
} from './student-app.dto';
import { StudentAppService } from './student-app.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Public')
@Controller('public')
export class PublicController {
  constructor(private readonly svc: StudentAppService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('branches')
  @ApiOperation({ summary: 'Branch names for the student registration form' })
  async branches(@Query() q: PublicBranchesQueryDto) {
    return { data: await this.svc.publicBranches(q.instituteSlug) };
  }
}

/** Student self-service. The student is always the logged-in user. */
@ApiTags('Student app')
@ApiBearerAuth('access-token')
@Controller('me')
export class StudentMeController {
  constructor(
    private readonly svc: StudentAppService,
    private readonly att: AttendanceService,
  ) {}

  @AnyAuthenticated()
  @Get('attendance/today')
  @ApiOperation({
    summary: "Today's classes + self check-in status (branch par app se attendance)",
  })
  async attendanceToday(@CurrentUser() ctx: AccessContext) {
    return { data: await this.att.studentToday(ctx) };
  }

  @AnyAuthenticated()
  @Throttle({ default: { limit: 20, ttl: 600_000 } })
  @Post('attendance/check-in')
  @ApiOperation({
    summary: 'Self check-in at the branch (location checked against branch geofence)',
  })
  async attendanceCheckIn(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: StudentCheckInDto,
    @Req() req: Request,
  ) {
    return { data: await this.att.studentCheckIn(ctx, dto, req.requestId) };
  }

  @AnyAuthenticated()
  @Get('attendance')
  @ApiOperation({ summary: 'Own attendance: overall, period (?from&to), batch-wise, records' })
  async attendance(@CurrentUser() ctx: AccessContext, @Query() q: MyAttendanceQueryDto) {
    return { data: await this.svc.myAttendance(ctx, q) };
  }

  @AnyAuthenticated()
  @Get('support')
  @ApiOperation({ summary: 'Own branch + institute contact details' })
  async support(@CurrentUser() ctx: AccessContext) {
    return { data: await this.svc.mySupport(ctx) };
  }

  @AnyAuthenticated()
  @Get('courses/:id/batches')
  @ApiOperation({ summary: 'Open batches (own branch) + fee plans for a published course' })
  async courseBatches(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.svc.courseBatches(ctx, id) };
  }

  @AnyAuthenticated()
  @Get('admission-requests')
  @ApiOperation({ summary: 'Own admission requests' })
  async admissionRequests(@CurrentUser() ctx: AccessContext) {
    return { data: await this.svc.myAdmissionRequests(ctx) };
  }

  @AnyAuthenticated()
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('admission-requests')
  @ApiOperation({ summary: 'Request admission to a course (branch admin approves)' })
  async createAdmission(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateAdmissionRequestDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createAdmissionRequest(ctx, dto, req.requestId) };
  }

  @AnyAuthenticated()
  @Post('admission-requests/:id/cancel')
  @ApiOperation({ summary: 'Cancel own pending admission request' })
  async cancelAdmission(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.svc.cancelMyAdmissionRequest(ctx, id, req.requestId) };
  }

  @AnyAuthenticated()
  @Get('attendance-corrections')
  @ApiOperation({ summary: 'Own attendance correction requests' })
  async corrections(@CurrentUser() ctx: AccessContext) {
    return { data: await this.svc.myCorrectionRequests(ctx) };
  }

  @AnyAuthenticated()
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('attendance-corrections')
  @ApiOperation({ summary: 'Request a correction for an own attendance record' })
  async createCorrection(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateCorrectionRequestDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createCorrectionRequest(ctx, dto, req.requestId) };
  }
}

@ApiTags('Student requests (admin)')
@ApiBearerAuth('access-token')
@Controller()
export class StudentRequestsController {
  constructor(private readonly svc: StudentAppService) {}

  @RequirePermissions('enrollments.read')
  @Get('admission-requests')
  @ApiOperation({ summary: 'Online admission requests (branch-scoped): ?status&branchId' })
  async admissions(@CurrentUser() ctx: AccessContext, @Query() q: RequestListQueryDto) {
    return this.svc.listAdmissionRequests(ctx, q);
  }

  @RequirePermissions('enrollments.create')
  @Post('admission-requests/:id/approve')
  @ApiOperation({ summary: 'Approve: creates the enrollment (+ fee account if feePlanId)' })
  async approveAdmission(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: ApproveAdmissionDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.approveAdmission(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('enrollments.create')
  @Post('admission-requests/:id/reject')
  @ApiOperation({ summary: 'Reject with a reason' })
  async rejectAdmission(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: RejectDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.rejectAdmission(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('attendance.read')
  @Get('attendance-correction-requests')
  @ApiOperation({ summary: 'Student attendance correction requests (branch-scoped)' })
  async corrections(@CurrentUser() ctx: AccessContext, @Query() q: RequestListQueryDto) {
    return this.svc.listCorrectionRequests(ctx, q);
  }

  @RequirePermissions('attendance.correct')
  @Post('attendance-correction-requests/:id/approve')
  @ApiOperation({ summary: 'Approve: applies the audited attendance correction' })
  async approveCorrection(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: DecisionNoteDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.approveCorrection(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('attendance.correct')
  @Post('attendance-correction-requests/:id/reject')
  @ApiOperation({ summary: 'Reject with a reason' })
  async rejectCorrection(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: RejectDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.rejectCorrection(ctx, id, dto, req.requestId) };
  }
}
