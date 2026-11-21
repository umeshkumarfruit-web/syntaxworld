-- =====================================================================
-- Phase 4 Step 3b: payments, refunds, cash closing - DB level niyam
-- =====================================================================

-- Ek payment par ek waqt mein sirf ek refund chal sakta hai (requested/approved)
CREATE UNIQUE INDEX "refunds_one_open_per_payment"
  ON "refunds" ("payment_id") WHERE "status" IN ('requested', 'approved');

-- Paid refund ki tareekh zaroori
ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_paid_has_date" CHECK ("status" <> 'paid' OR "paid_at" IS NOT NULL);

ALTER TABLE "cash_closings"
  ADD CONSTRAINT "cash_closings_amounts_non_negative" CHECK ("expected_cash" >= 0 AND "counted_cash" >= 0);

-- UPI payment ke saath reference zaroori
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_upi_needs_reference" CHECK ("mode" <> 'upi' OR "upi_reference" IS NOT NULL);

-- Ek hi UPI transaction do baar entry na ho (void hui entry ko chhodkar)
CREATE UNIQUE INDEX "payments_upi_reference_unique"
  ON "payments" ("institute_id", "upi_reference")
  WHERE "upi_reference" IS NOT NULL AND "status" <> 'voided';
