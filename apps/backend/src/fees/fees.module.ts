import { Module } from '@nestjs/common';
import { FeeAccountsService } from './fee-accounts.service';
import { FeePlansService } from './fee-plans.service';
import {
  CashClosingsController,
  PaymentsController,
  RefundsController,
} from './payments.controller';
import { PaymentsService } from './payments.service';
import {
  DiscountsController,
  FeeAccountsController,
  FeeInstallmentsController,
  FeePlansController,
  FeesController,
  MyFeesController,
  StudentFeesController,
} from './fees.controller';

/** Fee plans, fee accounts + EMI, discounts, dues. Payments, receipts, refunds, cash closing (Step 3b) */
@Module({
  controllers: [
    FeePlansController,
    FeeAccountsController,
    DiscountsController,
    FeeInstallmentsController,
    FeesController,
    StudentFeesController,
    MyFeesController,
    PaymentsController,
    RefundsController,
    CashClosingsController,
  ],
  providers: [FeePlansService, FeeAccountsService, PaymentsService],
  exports: [FeeAccountsService, PaymentsService],
})
export class FeesModule {}
