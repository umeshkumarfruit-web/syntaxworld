import { Module } from '@nestjs/common';
import { AcademicModule } from '../batches/academic.module';
import { FeesModule } from '../fees/fees.module';
import { SecretBox } from './crypto/secret-box';
import { GatewayAccountsController } from './gateway/gateway-accounts.controller';
import { GatewayAccountsService } from './gateway/gateway-accounts.service';
import { RazorpayClient } from './gateway/razorpay.client';
import {
  OnlinePaymentsController,
  RazorpayWebhookController,
} from './online/online-payments.controller';
import { OnlinePaymentsService } from './online/online-payments.service';
import { OnlineReconcileJob } from './online/online-reconcile.job';

/** Phase 9 finance: branch-wise payment gateway + student online payments (M2). */
@Module({
  imports: [FeesModule, AcademicModule],
  controllers: [GatewayAccountsController, OnlinePaymentsController, RazorpayWebhookController],
  providers: [
    SecretBox,
    RazorpayClient,
    GatewayAccountsService,
    OnlinePaymentsService,
    OnlineReconcileJob,
  ],
  exports: [SecretBox, RazorpayClient, GatewayAccountsService, OnlinePaymentsService],
})
export class FinanceModule {}
