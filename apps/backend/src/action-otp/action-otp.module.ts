import { Global, Module } from '@nestjs/common';
import { ActionOtpService } from './action-otp.service';

@Global()
@Module({ providers: [ActionOtpService], exports: [ActionOtpService] })
export class ActionOtpModule {}
