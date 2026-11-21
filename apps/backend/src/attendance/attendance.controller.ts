import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import {
  CheckInDto,
  CorrectStaffAttendanceDto,
  CorrectStudentAttendanceDto,
  DailyQueryDto,
  ManualStaffAttendanceDto,
  MarkAttendanceDto,
  MonthQueryDto,
  RangeQueryDto,
  SessionListQueryDto,
} from './attendance.dto';
import { AttendanceService } from './attendance.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Attendance')
@ApiBearerAuth('access-token')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly att: AttendanceService) {}

  // ---------------------------------------------------------------- students
  @RequirePermissions('attendance.mark')
  @Post('sessions')
  @ApiOperation({ summary: 'Batch ki attendance lagana (trainer: sirf aaj, sirf assigned batch)' })
  async mark(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: MarkAttendanceDto,
    @Req() req: Request,
  ) {
    return { data: await this.att.mark(ctx, dto, req.requestId) };
  }

  @RequirePermissions('attendance.read')
  @Get('sessions')
  @ApiOperation({ summary: 'Sessions list: ?branchId&batchId&from&to' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: SessionListQueryDto) {
    return this.att.listSessions(ctx, q);
  }

  @RequirePermissions('attendance.read')
  @Get('sessions/:id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.att.getSession(ctx, id) };
  }

  @RequirePermissions('attendance.correct')
  @Put('sessions/:id/records/:studentId')
  @ApiOperation({ summary: 'Correction: purani + nayi value + reason audit hota hai' })
  async correct(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('studentId', uuid()) studentId: string,
    @Body() dto: CorrectStudentAttendanceDto,
    @Req() req: Request,
  ) {
    return { data: await this.att.correctStudent(ctx, id, studentId, dto, req.requestId) };
  }

  @RequirePermissions('attendance.read')
  @Get('daily')
  @ApiOperation({ summary: 'Ek din: har running batch, marked ya nahi, absent students' })
  async daily(@CurrentUser() ctx: AccessContext, @Query() q: DailyQueryDto) {
    return { data: await this.att.daily(ctx, q) };
  }

  @RequirePermissions('attendance.read')
  @Get('report')
  @ApiOperation({ summary: 'Batch-wise % (from/to); batchId do toh student-wise bhi' })
  async report(@CurrentUser() ctx: AccessContext, @Query() q: RangeQueryDto) {
    return { data: await this.att.report(ctx, q) };
  }

  @RequirePermissions('attendance.read')
  @Get('students/:id')
  @ApiOperation({ summary: 'Ek student ki attendance history + %' })
  async student(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Query() q: RangeQueryDto,
  ) {
    return { data: await this.att.studentSummary(ctx, id, q) };
  }

  // ---------------------------------------------------------------- staff (self)
  @RequirePermissions('attendance.self')
  @Post('me/check-in')
  @ApiOperation({ summary: 'Staff check-in (location sirf isi waqt)' })
  async checkIn(@CurrentUser() ctx: AccessContext, @Body() dto: CheckInDto, @Req() req: Request) {
    return { data: await this.att.checkIn(ctx, dto, req.requestId) };
  }

  @RequirePermissions('attendance.self')
  @Post('me/check-out')
  @HttpCode(HttpStatus.OK)
  async checkOut(@CurrentUser() ctx: AccessContext, @Body() dto: CheckInDto, @Req() req: Request) {
    return { data: await this.att.checkOut(ctx, dto, req.requestId) };
  }

  @RequirePermissions('attendance.self')
  @Get('me/today')
  async myToday(@CurrentUser() ctx: AccessContext) {
    return { data: await this.att.myToday(ctx) };
  }

  // ---------------------------------------------------------------- staff (admin)
  @RequirePermissions('attendance.staff.read')
  @Get('staff/daily')
  @ApiOperation({ summary: 'Staff ek din: present / late / absent / leave / holiday' })
  async staffDaily(@CurrentUser() ctx: AccessContext, @Query() q: DailyQueryDto) {
    return { data: await this.att.staffDaily(ctx, q) };
  }

  @RequirePermissions('attendance.staff.read')
  @Get('staff/monthly')
  @ApiOperation({ summary: '?month=YYYY-MM: working days, present, late, absent, leave' })
  async staffMonthly(@CurrentUser() ctx: AccessContext, @Query() q: MonthQueryDto) {
    return { data: await this.att.staffMonthly(ctx, q) };
  }

  @RequirePermissions('attendance.staff.read')
  @Get('staff/:staffId')
  async staffHistory(
    @CurrentUser() ctx: AccessContext,
    @Param('staffId', uuid()) staffId: string,
    @Query() q: RangeQueryDto,
  ) {
    return { data: await this.att.staffHistory(ctx, staffId, q) };
  }

  @RequirePermissions('attendance.correct')
  @Post('staff/manual')
  @ApiOperation({ summary: 'Bhool gaya check-in: admin entry (reason ke saath, audited)' })
  async manual(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: ManualStaffAttendanceDto,
    @Req() req: Request,
  ) {
    return { data: await this.att.manualStaff(ctx, dto, req.requestId) };
  }

  @RequirePermissions('attendance.correct')
  @Patch('staff/records/:id')
  @ApiOperation({ summary: 'Staff attendance correction (purani/nayi value + reason audited)' })
  async correctStaff(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: CorrectStaffAttendanceDto,
    @Req() req: Request,
  ) {
    return { data: await this.att.correctStaff(ctx, id, dto, req.requestId) };
  }
}
