-- CreateEnum
CREATE TYPE "GatewayOrderPurpose" AS ENUM ('fee_payment', 'batch_purchase');

-- AlterTable
ALTER TABLE "batches" ADD COLUMN     "online_admission" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "online_fee_plan_id" UUID;

-- AlterTable
ALTER TABLE "gateway_orders" ADD COLUMN     "batch_id" UUID,
ADD COLUMN     "fee_plan_id" UUID,
ADD COLUMN     "purpose" "GatewayOrderPurpose" NOT NULL DEFAULT 'fee_payment',
ALTER COLUMN "fee_account_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "gateway_orders_batch_id_student_id_idx" ON "gateway_orders"("batch_id", "student_id");

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_online_fee_plan_id_fkey" FOREIGN KEY ("online_fee_plan_id") REFERENCES "fee_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_institute_id_batch_id_fkey" FOREIGN KEY ("institute_id", "batch_id") REFERENCES "batches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_fee_plan_id_fkey" FOREIGN KEY ("fee_plan_id") REFERENCES "fee_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------
-- Phase 9: online admission (batch purchase) guards
-- ---------------------------------------------------------------------

-- Online admission ON tabhi jab fee plan chuna ho
ALTER TABLE "batches" ADD CONSTRAINT "batches_online_admission_needs_plan"
  CHECK ("online_admission" = false OR "online_fee_plan_id" IS NOT NULL);

-- Purpose ke hisaab se zaroori columns; paid order ka fee account hamesha hota hai
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_purpose_fields" CHECK (
  ("purpose" = 'fee_payment' AND "fee_account_id" IS NOT NULL)
  OR ("purpose" = 'batch_purchase' AND "batch_id" IS NOT NULL AND "fee_plan_id" IS NOT NULL)
);
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_paid_has_account"
  CHECK ("status" <> 'paid' OR "fee_account_id" IS NOT NULL);

-- Guard: fee_account_id sirf ek baar (NULL -> value) set ho sakta hai; purpose/batch/plan fixed
CREATE OR REPLACE FUNCTION sw_gateway_order_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.institute_id IS DISTINCT FROM OLD.institute_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR (OLD.fee_account_id IS NOT NULL AND NEW.fee_account_id IS DISTINCT FROM OLD.fee_account_id)
     OR NEW.purpose IS DISTINCT FROM OLD.purpose
     OR NEW.batch_id IS DISTINCT FROM OLD.batch_id
     OR NEW.fee_plan_id IS DISTINCT FROM OLD.fee_plan_id
     OR NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.env IS DISTINCT FROM OLD.env
     OR NEW.provider_order_id IS DISTINCT FROM OLD.provider_order_id
     OR NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.amount_paise IS DISTINCT FROM OLD.amount_paise
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id)
     OR (OLD.provider_payment_id IS NOT NULL AND NEW.provider_payment_id IS DISTINCT FROM OLD.provider_payment_id)
     OR (OLD.status = 'paid' AND NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'GATEWAY_ORDER_IMMUTABLE: amount, account and order cannot change'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
