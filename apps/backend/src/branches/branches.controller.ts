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
import { BranchListQueryDto, CreateBranchDto, UpdateBranchDto } from './branches.dto';
import { BranchesService } from './branches.service';

@ApiTags('Branches')
@ApiBearerAuth('access-token')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @RequirePermissions('branches.read')
  @Get()
  @ApiOperation({ summary: 'SA ko saari branches, BA/Trainer ko sirf apni' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: BranchListQueryDto) {
    return this.branches.list(ctx, q);
  }

  @RequirePermissions('branches.create')
  @Post()
  @ApiOperation({ summary: 'Nayi branch (SA)' })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateBranchDto,
    @Req() req: Request,
  ) {
    return { data: await this.branches.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('branches.read')
  @Get(':id')
  @ApiOperation({ summary: 'Ek branch (scope ke bahar = 404)' })
  async get(@CurrentUser() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return { data: await this.branches.get(ctx, id) };
  }

  @RequirePermissions('branches.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Branch edit / activate / deactivate (SA)' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBranchDto,
    @Req() req: Request,
  ) {
    return { data: await this.branches.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('branches.delete')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Soft delete (SA). Active batch / pending fees ho toh 409' })
  async remove(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.branches.remove(ctx, id, req.requestId);
  }
}
