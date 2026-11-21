import { Module } from '@nestjs/common';
import { FeeAccountsService } from './fee-accounts.service';
import { FeePlansService } from './fee-plans.service';
import {
  DiscountsController,
  FeeAccountsController,
  FeeInstallmentsController,
  FeePlansController,
  FeesController,
  MyFeesController,
  StudentFeesController,
} from './fees.controller';

/** Fee plans, fee accounts + EMI, discounts, dues. Payments/receipts/refunds: Step 3b */
@Module({
  controllers: [
    FeePlansController,
    FeeAccountsController,
    DiscountsController,
    FeeInstallmentsController,
    FeesController,
    StudentFeesController,
    MyFeesController,
  ],
  providers: [FeePlansService, FeeAccountsService],
  exports: [FeeAccountsService],
})
export class FeesModule {}
