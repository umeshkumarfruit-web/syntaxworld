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
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { CreateZoneDto, UpdateZoneDto, ZoneListQueryDto } from './zones.dto';
import { AttendanceZonesService } from './zones.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Attendance zones')
@ApiBearerAuth('access-token')
@RequirePermissions('attendance.zones.manage')
@Controller('attendance-zones')
export class AttendanceZonesController {
  constructor(private readonly zones: AttendanceZonesService) {}

  @Get()
  @ApiOperation({ summary: 'Attendance zones (?branchId)' })
  async list(@CurrentUser() ctx: AccessContext, @Query() q: ZoneListQueryDto) {
    return { data: await this.zones.list(ctx, q.branchId) };
  }

  @Post()
  @ApiOperation({ summary: 'Zone banana: location + range (meter), students / staff / both' })
  async create(@CurrentUser() ctx: AccessContext, @Body() dto: CreateZoneDto, @Req() req: Request) {
    return { data: await this.zones.create(ctx, dto, req.requestId) };
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Zone badalna (range, location, kiske liye, on/off)' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateZoneDto,
    @Req() req: Request,
  ) {
    return { data: await this.zones.update(ctx, id, dto, req.requestId) };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Zone hatana' })
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    await this.zones.remove(ctx, id, req.requestId);
  }
}
