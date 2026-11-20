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
import { AssignTrainerDto, BatchListQueryDto, CreateBatchDto, UpdateBatchDto } from './batches.dto';
import { BatchesService } from './batches.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Batches')
@ApiBearerAuth('access-token')
@Controller('batches')
export class BatchesController {
  constructor(private readonly batches: BatchesService) {}

  @RequirePermissions('batches.read')
  @Get()
  @ApiOperation({
    summary: 'SA/BA: branch scope · Trainer: apne batches · Student: enrolled batches',
  })
  list(@CurrentUser() ctx: AccessContext, @Query() q: BatchListQueryDto) {
    return this.batches.list(ctx, q);
  }

  @RequirePermissions('batches.create')
  @Post()
  @ApiOperation({ summary: 'Naya batch (BA sirf apni branch mein)' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateBatchDto,
    @Req() req: Request,
  ) {
    return { data: await this.batches.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('batches.read')
  @Get(':id')
  @ApiOperation({ summary: 'Batch + courses + current trainers + enrolled count' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.batches.get(ctx, id) };
  }

  @RequirePermissions('batches.update')
  @Patch(':id')
  @ApiOperation({
    summary: 'Schedule, capacity, status (upcoming -> running -> completed), courses',
  })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateBatchDto,
    @Req() req: Request,
  ) {
    return { data: await this.batches.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('batches.assign_trainer')
  @Post(':id/trainers')
  @ApiOperation({ summary: 'Trainer assign (usi branch ka trainer role zaroori)' })
  async assign(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: AssignTrainerDto,
    @Req() req: Request,
  ) {
    return { data: await this.batches.assignTrainer(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('batches.assign_trainer')
  @Delete(':id/trainers/:assignmentId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Trainer hatao (to_date lagti hai, history rehti hai)' })
  async unassign(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('assignmentId', uuid()) assignmentId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.batches.unassignTrainer(ctx, id, assignmentId, req.requestId);
  }

  @RequirePermissions('students.read')
  @Get(':id/students')
  @ApiOperation({ summary: 'Batch ke active students (attendance list)' })
  async students(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.batches.students(ctx, id) };
  }
}
