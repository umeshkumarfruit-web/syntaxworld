-- CreateEnum
CREATE TYPE "GatewayOrderStatus" AS ENUM ('created', 'paid', 'failed', 'expired', 'needs_review');

-- AlterTable
ALTER TABLE "gateway_events" ADD COLUMN     "gateway_account_id" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "gateway_account_id" UUID;

-- CreateTable
CREATE TABLE "gateway_orders" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "fee_account_id" UUID NOT NULL,
    "gateway_account_id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'razorpay',
    "env" "GatewayEnv" NOT NULL,
    "provider_order_id" VARCHAR(100) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "amount_paise" BIGINT NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "status" "GatewayOrderStatus" NOT NULL DEFAULT 'created',
    "provider_payment_id" VARCHAR(100),
    "payment_id" UUID,
    "method" VARCHAR(30),
    "failure_reason" VARCHAR(300),
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "last_checked_at" TIMESTAMPTZ(6),
    "paid_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "gateway_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gateway_orders_provider_order_id_key" ON "gateway_orders"("provider_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_orders_provider_payment_id_key" ON "gateway_orders"("provider_payment_id");

-- CreateIndex
CREATE UNIQUE INDEX "gateway_orders_payment_id_key" ON "gateway_orders"("payment_id");

-- CreateIndex
CREATE INDEX "gateway_orders_institute_id_branch_id_status_created_at_idx" ON "gateway_orders"("institute_id", "branch_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "gateway_orders_student_id_created_at_idx" ON "gateway_orders"("student_id", "created_at");

-- CreateIndex
CREATE INDEX "gateway_orders_fee_account_id_idx" ON "gateway_orders"("fee_account_id");

-- CreateIndex
CREATE INDEX "gateway_orders_status_created_at_idx" ON "gateway_orders"("status", "created_at");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_institute_id_gateway_account_id_fkey" FOREIGN KEY ("institute_id", "gateway_account_id") REFERENCES "payment_gateway_accounts"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_events" ADD CONSTRAINT "gateway_events_gateway_account_id_fkey" FOREIGN KEY ("gateway_account_id") REFERENCES "payment_gateway_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_institute_id_student_id_fkey" FOREIGN KEY ("institute_id", "student_id") REFERENCES "student_profiles"("institute_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_institute_id_fee_account_id_fkey" FOREIGN KEY ("institute_id", "fee_account_id") REFERENCES "student_fee_accounts"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_institute_id_gateway_account_id_fkey" FOREIGN KEY ("institute_id", "gateway_account_id") REFERENCES "payment_gateway_accounts"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------
-- Phase 9 M2 guards (raw SQL)
-- ---------------------------------------------------------------------

-- Online payment ke saath gateway account + Razorpay order/payment id zaroori.
-- (Purane rows mein mode='online' kabhi bana hi nahi, isliye ye CHECK safe hai.)
ALTER TABLE "payments" ADD CONSTRAINT "payments_online_needs_gateway" CHECK (
  "mode" <> 'online'
  OR ("gateway_account_id" IS NOT NULL AND "gateway_order_id" IS NOT NULL AND "gateway_payment_id" IS NOT NULL)
);

ALTER TABLE "gateway_orders"
  ADD CONSTRAINT "gateway_orders_amount_positive" CHECK ("amount" > 0 AND "amount_paise" > 0),
  ADD CONSTRAINT "gateway_orders_paise_match" CHECK ("amount_paise" = ROUND("amount" * 100)),
  ADD CONSTRAINT "gateway_orders_currency_inr" CHECK ("currency" = 'INR'),
  ADD CONSTRAINT "gateway_orders_paid_has_payment" CHECK (
    "status" <> 'paid' OR ("payment_id" IS NOT NULL AND "provider_payment_id" IS NOT NULL AND "paid_at" IS NOT NULL)
  );

-- Gateway order delete / truncate nahi hota
CREATE TRIGGER "gateway_orders_no_delete" BEFORE DELETE ON "gateway_orders"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "gateway_orders_no_truncate" BEFORE TRUNCATE ON "gateway_orders"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();

-- Order ka paisa / student / account / Razorpay order kabhi nahi badlega.
-- payment_id aur provider_payment_id ek baar set hone ke baad fixed. paid order wapas nahi khulta.
CREATE OR REPLACE FUNCTION sw_gateway_order_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.institute_id IS DISTINCT FROM OLD.institute_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.fee_account_id IS DISTINCT FROM OLD.fee_account_id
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
CREATE TRIGGER "gateway_orders_guard" BEFORE UPDATE ON "gateway_orders"
  FOR EACH ROW EXECUTE FUNCTION sw_gateway_order_guard();

-- payments guard: ab gateway columns bhi ek baar set hone ke baad fixed
CREATE OR REPLACE FUNCTION sw_payment_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount
     OR NEW.mode IS DISTINCT FROM OLD.mode
     OR NEW.institute_id IS DISTINCT FROM OLD.institute_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.student_id IS DISTINCT FROM OLD.student_id
     OR NEW.fee_account_id IS DISTINCT FROM OLD.fee_account_id
     OR NEW.collected_by IS DISTINCT FROM OLD.collected_by
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id
     OR (OLD.gateway_order_id IS NOT NULL AND NEW.gateway_order_id IS DISTINCT FROM OLD.gateway_order_id)
     OR (OLD.gateway_payment_id IS NOT NULL AND NEW.gateway_payment_id IS DISTINCT FROM OLD.gateway_payment_id) THEN
    RAISE EXCEPTION 'PAYMENT_IMMUTABLE: amount, mode, student, account and collector cannot change'
      USING ERRCODE = 'P0001';
  END IF;
  IF OLD.voided_at IS NOT NULL AND (
       NEW.voided_at IS DISTINCT FROM OLD.voided_at
       OR NEW.voided_by IS DISTINCT FROM OLD.voided_by
       OR NEW.void_reason IS DISTINCT FROM OLD.void_reason
       OR NEW.status IS DISTINCT FROM OLD.status) THEN
    RAISE EXCEPTION 'PAYMENT_IMMUTABLE: a voided payment cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

-- gateway_events guard: gateway_account_id bhi immutable
CREATE OR REPLACE FUNCTION sw_gateway_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.signature_valid IS DISTINCT FROM OLD.signature_valid
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR NEW.gateway_account_id IS DISTINCT FROM OLD.gateway_account_id
     OR (OLD.processed_at IS NOT NULL AND NEW.processed_at IS DISTINCT FROM OLD.processed_at)
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id) THEN
    RAISE EXCEPTION 'APPEND_ONLY: gateway event fields are immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
