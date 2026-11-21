-- =====================================================================
-- Phase 4 Step 3a: fee plans, fee accounts, EMI - paise ke niyam DB level par
-- App code mein bug ho tab bhi hisaab galat save nahi hoga.
-- =====================================================================

ALTER TABLE "fee_plans"
  ADD CONSTRAINT "fee_plans_total_positive" CHECK ("total_amount" > 0),
  ADD CONSTRAINT "fee_plans_installment_count_positive" CHECK ("installment_count" >= 1);

ALTER TABLE "fee_plan_installments"
  ADD CONSTRAINT "fee_plan_installments_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "fee_plan_installments_due_after_non_negative" CHECK ("due_after_days" >= 0),
  ADD CONSTRAINT "fee_plan_installments_seq_positive" CHECK ("seq" >= 1);

-- Hisaab hamesha milna chahiye:
--   net = gross - discount,  balance = net - paid,  balance kabhi negative nahi
ALTER TABLE "student_fee_accounts"
  ADD CONSTRAINT "student_fee_accounts_amounts_non_negative" CHECK (
    "gross_amount" >= 0 AND "discount_amount" >= 0 AND "paid_amount" >= 0 AND "balance_amount" >= 0
  ),
  ADD CONSTRAINT "student_fee_accounts_net_matches" CHECK ("net_amount" = "gross_amount" - "discount_amount"),
  ADD CONSTRAINT "student_fee_accounts_balance_matches" CHECK ("balance_amount" = "net_amount" - "paid_amount");

-- Ek fee account par ek waqt mein sirf ek discount approval ke liye pending
CREATE UNIQUE INDEX "discounts_one_pending_per_account"
  ON "discounts" ("fee_account_id") WHERE "status" = 'pending';
