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
import {
  AssignRoleDto,
  CreateStaffDto,
  SetStatusDto,
  StaffListQueryDto,
  UpdateStaffDto,
} from './staff.dto';
import { StaffService } from './staff.service';

const uuid = () => new ParseUUIDPipe();

@ApiTags('Staff & Roles')
@ApiBearerAuth('access-token')
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @RequirePermissions('staff.read')
  @Get()
  @ApiOperation({ summary: 'Staff list. BA ko sirf apni branch ka staff' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: StaffListQueryDto) {
    return this.staff.list(ctx, q);
  }

  @RequirePermissions('staff.create')
  @Post()
  @ApiOperation({
    summary:
      'Staff banana. SA: Branch Admin ya Trainer. BA: sirf apni branch ka Trainer. Temporary password ek baar milega',
  })
  async create(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: CreateStaffDto,
    @Req() req: Request,
  ) {
    return { data: await this.staff.create(ctx, dto, req.requestId) };
  }

  @RequirePermissions('staff.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.staff.get(ctx, id) };
  }

  @RequirePermissions('staff.read')
  @Get(':id/assignments')
  @ApiOperation({ summary: 'Trainer ke batches aur abhi ke students' })
  async assignments(@CurrentUser() ctx: AccessContext, @Param('id', uuid()) id: string) {
    return { data: await this.staff.assignments(ctx, id) };
  }

  @RequirePermissions('staff.update')
  @Patch(':id')
  @ApiOperation({ summary: 'Naam, phone, subjects; salary sirf SA' })
  async update(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: UpdateStaffDto,
    @Req() req: Request,
  ) {
    return { data: await this.staff.update(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('staff.update')
  @Post(':id/password-reset')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reset link user ke apne email/SMS par. Password kabhi admin ko nahi dikhta',
  })
  async passwordReset(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Req() req: Request,
  ) {
    return { data: await this.staff.sendPasswordReset(ctx, id, req.requestId) };
  }

  @RequirePermissions('staff.block')
  @Patch(':id/status')
  @ApiOperation({ summary: 'Activate / block. Block par saare sessions band' })
  async status(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: SetStatusDto,
    @Req() req: Request,
  ) {
    return { data: await this.staff.setStatus(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('roles.assign')
  @Post(':id/roles')
  @ApiOperation({ summary: 'Role do (SA). Koi khud ko role nahi de sakta' })
  async assignRole(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Body() dto: AssignRoleDto,
    @Req() req: Request,
  ) {
    return { data: await this.staff.assignRole(ctx, id, dto, req.requestId) };
  }

  @RequirePermissions('roles.assign')
  @Delete(':id/roles/:userRoleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Role hatao (SA). Aakhri Super Admin nahi hat sakta' })
  async removeRole(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid()) id: string,
    @Param('userRoleId', uuid()) userRoleId: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.staff.removeRole(ctx, id, userRoleId, req.requestId);
  }
}
