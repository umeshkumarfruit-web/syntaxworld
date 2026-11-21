import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { ExpensesService } from './expenses.service';
import { HolidaysAnnouncementsService } from './holidays-announcements.service';
import {
  AnnouncementQueryDto,
  CreateAnnouncementDto,
  CreateExpenseDto,
  CreateHolidayDto,
  ExpenseQueryDto,
  HolidayQueryDto,
  UpdateAnnouncementDto,
  UpdateExpenseDto,
  UpdateHolidayDto,
  VoidExpenseDto,
} from './operations.dto';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Holidays')
@ApiBearerAuth('access-token')
@Controller('holidays')
export class HolidaysController {
  constructor(private readonly svc: HolidaysAnnouncementsService) {}

  @AnyAuthenticated()
  @Get()
  @ApiOperation({ summary: 'Holidays (institute-wide + apni branch): ?from&to&branchId' })
  async list(@CurrentUser() ctx: AccessContext, @Query() q: HolidayQueryDto) {
    return { data: await this.svc.listHolidays(ctx, q) };
  }

  @RequirePermissions('holidays.manage')
  @Post()
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateHolidayDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createHoliday(ctx, dto, req.requestId) };
  }

  @RequirePermissions('holidays.manage')
  @Patch(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateHolidayDto,
    @Req() req: Request,
  ) {
    await this.svc.updateHoliday(ctx, id, dto, req.requestId);
  }

  @RequirePermissions('holidays.manage')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.svc.deleteHoliday(ctx, id, req.requestId);
  }
}

@ApiTags('Announcements')
@ApiBearerAuth('access-token')
@Controller()
export class AnnouncementsController {
  constructor(private readonly svc: HolidaysAnnouncementsService) {}

  @RequirePermissions('announcements.create')
  @Get('announcements')
  @ApiOperation({
    summary: 'Manage list (scope ke andar): ?branchId&batchId&status=published|scheduled',
  })
  list(@CurrentUser() ctx: AccessContext, @Query() q: AnnouncementQueryDto) {
    return this.svc.listAnnouncements(ctx, q);
  }

  @RequirePermissions('announcements.create')
  @Post('announcements')
  @ApiOperation({ summary: 'institute (SA) / branch (BA) / batch; audience; publishAt schedule' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateAnnouncementDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.createAnnouncement(ctx, dto, req.requestId) };
  }

  @RequirePermissions('announcements.create')
  @Patch('announcements/:id')
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateAnnouncementDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.updateAnnouncement(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('announcements.delete')
  @Delete('announcements/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.svc.deleteAnnouncement(ctx, id, req.requestId);
  }

  @AnyAuthenticated()
  @Get('me/announcements')
  @ApiOperation({ summary: 'Meri feed: published + mere liye (role, branch, batch)' })
  feed(@CurrentUser() ctx: AccessContext, @Query() q: AnnouncementQueryDto) {
    return this.svc.feed(ctx, q);
  }
}

@ApiTags('Expenses')
@ApiBearerAuth('access-token')
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly svc: ExpensesService) {}

  @RequirePermissions('expenses.read')
  @Get()
  @ApiOperation({ summary: '?branchId&category&from&to + totals (backend decimal)' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: ExpenseQueryDto) {
    return this.svc.list(ctx, q);
  }

  @RequirePermissions('expenses.create')
  @Post()
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateExpenseDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('expenses.update')
  @Patch(':id')
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateExpenseDto,
    @Req() req: Request,
  ) {
    return { data: await this.svc.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('expenses.delete')
  @Post(':id/void')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete nahi: void (reason audited). Sirf Super Admin' })
  async void(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: VoidExpenseDto,
    @Req() req: Request,
  ) {
    await this.svc.void(ctx, id, dto, req.requestId);
  }
}
