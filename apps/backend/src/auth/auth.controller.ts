import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AccessContext } from '../access/access-context';
import { AnyAuthenticated, CurrentUser, Public } from '../common/decorators';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshDto,
  RegisterDto,
  RegisterSendCodeDto,
  ResetPasswordDto,
  TokenPairDto,
} from './auth.dto';
import { AuthService, RequestMeta } from './auth.service';

function meta(req: Request): RequestMeta {
  return { ip: req.ip, userAgent: req.header('user-agent'), requestId: req.requestId };
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login (institute slug + email/phone + password)' })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({
    description: 'INVALID_CREDENTIALS (generic, account hai ya nahi nahi batata)',
  })
  @ApiTooManyRequestsResponse({ description: 'RATE_LIMITED: 5 per minute per IP + identifier' })
  async login(@Body() dto: LoginDto, @Req() req: Request) {
    return { data: await this.auth.login(dto, meta(req)) };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 600_000 } })
  @Post('register')
  @ApiOperation({ summary: 'Student self-registration (student role, admission baad mein)' })
  @ApiCreatedResponse({ description: '{ data: { userId } }' })
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    return { data: await this.auth.register(dto, meta(req)) };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('register/options')
  @ApiOperation({
    summary: 'Does self-registration need an email code? (SMTP set up on the server)',
  })
  registerOptions() {
    return { data: { emailVerification: this.auth.emailVerificationRequired } };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post('register/send-code')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a 6-digit code before self-registration (10 min, 5 tries)' })
  async registerSendCode(@Body() dto: RegisterSendCodeDto, @Req() req: Request) {
    return { data: await this.auth.sendRegisterCode(dto, meta(req)) };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh token rotation (purana token dobara aaya toh session band)' })
  @ApiOkResponse({ type: TokenPairDto })
  async refresh(@Body() dto: RefreshDto, @Req() req: Request) {
    return { data: await this.auth.refresh(dto.refreshToken, meta(req)) };
  }

  @AnyAuthenticated()
  @ApiBearerAuth('access-token')
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Is device ka session band' })
  @ApiNoContentResponse()
  async logout(@CurrentUser() ctx: AccessContext, @Req() req: Request): Promise<void> {
    await this.auth.logout(ctx, meta(req));
  }

  @AnyAuthenticated()
  @ApiBearerAuth('access-token')
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Saare devices se logout' })
  async logoutAll(@CurrentUser() ctx: AccessContext, @Req() req: Request) {
    return { data: { sessionsRevoked: await this.auth.logoutAll(ctx, meta(req)) } };
  }

  @AnyAuthenticated()
  @ApiBearerAuth('access-token')
  @Get('me')
  @ApiOperation({
    summary: 'User, institute, roles, branch scope aur permissions (app menu isi se)',
  })
  async me(@CurrentUser() ctx: AccessContext) {
    return { data: await this.auth.me(ctx) };
  }

  @AnyAuthenticated()
  @ApiBearerAuth('access-token')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Password badlo; baaki saare devices logout' })
  async changePassword(
    @CurrentUser() ctx: AccessContext,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.changePassword(ctx, dto, meta(req));
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 600_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary:
      'Hamesha same jawab (account hai ya nahi, pata nahi chalta). Token MESSAGE_DRIVER se jaata hai',
  })
  @ApiAcceptedResponse()
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    await this.auth.forgotPassword(dto, meta(req));
    // selfService: server ka setting (SMS/email provider juda hai ya nahi) - account ke baare mein kuch nahi batata
    if (!this.auth.canSendResetCodes) {
      return {
        data: {
          selfService: false,
          message: 'Password reset is done by your branch office. Please contact them.',
        },
      };
    }
    return {
      data: {
        selfService: true,
        message: 'If the account exists, reset instructions will be sent.',
      },
    };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 600_000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Token + naya password. Token 15 min, ek hi baar; saare devices logout',
  })
  @ApiNoContentResponse()
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request): Promise<void> {
    await this.auth.resetPassword(dto, meta(req));
  }
}

@ApiTags('Auth')
@ApiBearerAuth('access-token')
@Controller('me/sessions')
export class MySessionsController {
  constructor(private readonly auth: AuthService) {}

  @AnyAuthenticated()
  @Get()
  @ApiOperation({ summary: 'Mere logged-in devices' })
  async list(@CurrentUser() ctx: AccessContext) {
    return { data: await this.auth.listSessions(ctx) };
  }

  @AnyAuthenticated()
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Ek device logout (sirf apna session)' })
  async revoke(
    @CurrentUser() ctx: AccessContext,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<void> {
    await this.auth.revokeSession(ctx, id, meta(req));
  }
}
