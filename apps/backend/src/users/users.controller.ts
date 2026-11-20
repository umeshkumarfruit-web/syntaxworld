import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AuthService } from '../auth/auth.service';
import { AnyAuthenticated, CurrentUser, RequirePermissions } from '../common/decorators';
import { SetStatusDto } from '../staff/staff.dto';
import { UserListQueryDto } from './users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly auth: AuthService,
  ) {}

  @AnyAuthenticated()
  @Get('me')
  @ApiOperation({ summary: 'Mera account (auth/me jaisa)' })
  async me(@CurrentUser() ctx: AccessContext) {
    return { data: await this.auth.me(ctx) };
  }

  @RequirePermissions('staff.read', 'students.read')
  @Get()
  @ApiOperation({ summary: 'Saare login accounts (SA: poora institute, BA: apni branch)' })
  list(@CurrentUser() ctx: AccessContext, @Query() q: UserListQueryDto) {
    return this.users.list(ctx, q);
  }

  @RequirePermissions('staff.read', 'students.read')
  @Get(':id')
  async get(@CurrentUser() ctx: AccessContext, @Param('id', new ParseUUIDPipe()) id: string) {
    return { data: await this.users.get(ctx, id) };
  }

  @RequirePermissions('staff.block')
  @Patch(':id/status')
  @ApiOperation({
    summary: 'Account active/block. Block = saare sessions band. Aakhri Super Admin block nahi',
  })
  async status(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: SetStatusDto,
    @Req() req: Request,
  ) {
    return { data: await this.users.setStatus(ctx, id, dto, req.requestId) };
  }
}
