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
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import { CreateSuperAdminDto, PurgeConfirmDto, SetAdminPasswordDto, SetAdminStatusDto, UpdateAdminLoginDto } from './developer.dto';
import { DeveloperService } from './developer.service';

const uuid = new ParseUUIDPipe();

/** Developer console - poora controller sirf `developer.console` permission ke saath */
@ApiTags('Developer')
@ApiBearerAuth('access-token')
@RequirePermissions('developer.console')
@Controller('developer')
export class DeveloperController {
  constructor(private readonly dev: DeveloperService) {}

  @Get('admins')
  @ApiOperation({ summary: 'Saare Super Admin + Branch Admin (Trash wale bhi)' })
  async admins(@CurrentUser() ctx: AccessContext) {
    return { data: await this.dev.listAdmins(ctx) };
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('admins')
  @ApiOperation({ summary: 'Naya Super Admin (sab branches). Password khaali = auto, sirf ek baar dikhega' })
  async createSuperAdmin(@CurrentUser() ctx: AccessContext, @Body() dto: CreateSuperAdminDto, @Req() req: Request) {
    return { data: await this.dev.createSuperAdmin(ctx, dto, req.requestId) };
  }

  @Patch('admins/:id')
  @ApiOperation({ summary: 'Admin ka login email / phone / naam badalna' })
  async updateLogin(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid) id: string,
    @Body() dto: UpdateAdminLoginDto,
    @Req() req: Request,
  ) {
    return { data: await this.dev.updateLogin(ctx, id, dto, req.requestId) };
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('admins/:id/password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Naya password (khud likho ya auto). Sab devices se logout' })
  async setPassword(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid) id: string,
    @Body() dto: SetAdminPasswordDto,
    @Req() req: Request,
  ) {
    return { data: await this.dev.setPassword(ctx, id, dto.password, req.requestId) };
  }

  @Post('admins/:id/status')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login chalu / band' })
  async setStatus(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid) id: string,
    @Body() dto: SetAdminStatusDto,
    @Req() req: Request,
  ) {
    return { data: await this.dev.setStatus(ctx, id, dto, req.requestId) };
  }

  @Delete('admins/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Admin ko Trash mein (bina OTP, soft delete)' })
  async deleteAdmin(@CurrentUser() ctx: AccessContext, @Param('id', uuid) id: string, @Req() req: Request) {
    await this.dev.deleteAdmin(ctx, id, req.requestId);
  }

  @Post('admins/:id/restore')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Trash se admin wapas' })
  async restoreAdmin(@CurrentUser() ctx: AccessContext, @Param('id', uuid) id: string, @Req() req: Request) {
    return { data: await this.dev.restoreAdmin(ctx, id, req.requestId) };
  }

  @Post('admins/:id/purge')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Trash se hamesha ke liye (confirm: DELETE)' })
  async purgeAdmin(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid) id: string,
    @Body() _dto: PurgeConfirmDto,
    @Req() req: Request,
  ) {
    await this.dev.purgeAdmin(ctx, id, req.requestId);
  }

  @Get('branches')
  @ApiOperation({ summary: 'Saari branches (Trash wali bhi)' })
  async branches(@CurrentUser() ctx: AccessContext) {
    return { data: await this.dev.listBranches(ctx) };
  }

  @Delete('branches/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Branch ko Trash mein (bina OTP, data safe)' })
  async deleteBranch(@CurrentUser() ctx: AccessContext, @Param('id', uuid) id: string, @Req() req: Request) {
    await this.dev.deleteBranch(ctx, id, req.requestId);
  }

  @Post('branches/:id/restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Trash se branch wapas (uska saara data aur admins ka access bhi)' })
  async restoreBranch(@CurrentUser() ctx: AccessContext, @Param('id', uuid) id: string, @Req() req: Request) {
    await this.dev.restoreBranch(ctx, id, req.requestId);
  }

  @Post('branches/:id/purge')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Trash se hamesha ke liye (confirm: DELETE)' })
  async purgeBranch(
    @CurrentUser() ctx: AccessContext,
    @Param('id', uuid) id: string,
    @Body() _dto: PurgeConfirmDto,
    @Req() req: Request,
  ) {
    await this.dev.purgeBranch(ctx, id, req.requestId);
  }

  @Get('activity')
  @ApiOperation({ summary: 'Developer + delete actions ka audit log' })
  async activity(@CurrentUser() ctx: AccessContext) {
    return { data: await this.dev.activity(ctx) };
  }
}
