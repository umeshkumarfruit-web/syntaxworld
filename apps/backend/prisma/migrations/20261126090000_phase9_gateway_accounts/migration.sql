-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('razorpay');

-- CreateEnum
CREATE TYPE "GatewayIntegrationType" AS ENUM ('direct_keys', 'route_linked', 'partner_oauth');

-- CreateEnum
CREATE TYPE "GatewayEnv" AS ENUM ('test', 'live');

-- CreateEnum
CREATE TYPE "GatewayAccountStatus" AS ENUM ('draft', 'verified', 'active', 'disabled', 'error');

-- CreateTable
CREATE TABLE "payment_gateway_accounts" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "provider" "PaymentProvider" NOT NULL DEFAULT 'razorpay',
    "integration_type" "GatewayIntegrationType" NOT NULL DEFAULT 'direct_keys',
    "env" "GatewayEnv" NOT NULL,
    "display_name" VARCHAR(80),
    "merchant_ref" VARCHAR(100),
    "key_id" VARCHAR(60) NOT NULL,
    "key_secret_enc" TEXT NOT NULL,
    "webhook_secret_enc" TEXT,
    "prev_webhook_secret_enc" TEXT,
    "prev_webhook_secret_until" TIMESTAMPTZ(6),
    "secrets_updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "GatewayAccountStatus" NOT NULL DEFAULT 'draft',
    "last_verified_at" TIMESTAMPTZ(6),
    "last_verify_error" VARCHAR(300),
    "activated_at" TIMESTAMPTZ(6),
    "disabled_at" TIMESTAMPTZ(6),
    "disabled_reason" VARCHAR(300),
    "created_by" UUID NOT NULL,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "payment_gateway_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_gateway_accounts_institute_id_branch_id_status_idx" ON "payment_gateway_accounts"("institute_id", "branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_accounts_institute_id_id_key" ON "payment_gateway_accounts"("institute_id", "id");

-- AddForeignKey
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------
-- Phase 9 guards (raw SQL)
-- ---------------------------------------------------------------------

-- Ek branch par ek hi ACTIVE gateway account (paisa hamesha ek hi jagah jaaye)
CREATE UNIQUE INDEX "payment_gateway_accounts_one_active_per_branch"
  ON "payment_gateway_accounts"("branch_id", "provider") WHERE "status" = 'active';

-- Ek (branch, provider, env) par ek hi non-disabled account (config ambiguous na ho)
CREATE UNIQUE INDEX "payment_gateway_accounts_one_current_per_env"
  ON "payment_gateway_accounts"("branch_id", "provider", "env") WHERE "status" <> 'disabled';

-- Key ID ka prefix env se match kare (rzp_test_ / rzp_live_)
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_key_env_chk"
  CHECK (
    "provider" <> 'razorpay'
    OR ("env" = 'test' AND "key_id" LIKE 'rzp\_test\_%')
    OR ("env" = 'live' AND "key_id" LIKE 'rzp\_live\_%')
  );

-- Active account ke liye webhook secret aur verification zaroori
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_active_chk"
  CHECK ("status" <> 'active' OR ("webhook_secret_enc" IS NOT NULL AND "last_verified_at" IS NOT NULL AND "activated_at" IS NOT NULL));

-- Disabled ke saath reason zaroori
ALTER TABLE "payment_gateway_accounts" ADD CONSTRAINT "payment_gateway_accounts_disabled_chk"
  CHECK ("status" <> 'disabled' OR ("disabled_at" IS NOT NULL AND "disabled_reason" IS NOT NULL));

-- Gateway account kabhi delete nahi hota (audit trail); sirf disable
CREATE OR REPLACE FUNCTION sw_gateway_account_no_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: payment gateway accounts cannot be deleted, disable them instead'
    USING ERRCODE = 'P0001';
END;
$$;
CREATE TRIGGER "payment_gateway_accounts_no_delete" BEFORE DELETE ON "payment_gateway_accounts"
  FOR EACH ROW EXECUTE FUNCTION sw_gateway_account_no_delete();

-- branch / institute / provider / env kabhi nahi badlega (destination swap na ho sake)
CREATE OR REPLACE FUNCTION sw_gateway_account_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.institute_id IS DISTINCT FROM OLD.institute_id
     OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.env IS DISTINCT FROM OLD.env
     OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'GATEWAY_ACCOUNT_IMMUTABLE: branch, provider and env cannot change'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "payment_gateway_accounts_guard" BEFORE UPDATE ON "payment_gateway_accounts"
  FOR EACH ROW EXECUTE FUNCTION sw_gateway_account_guard();
