-- =====================================================================
-- Syntax World ERP: database-level integrity guards (Prisma ye khud nahi bana sakta)
-- App code mein bug ho tab bhi database galat data accept nahi karega.
-- (Pichhli migration 20261120093749_integrity_guards galti se khaali apply ho gayi thi;
--  asli SQL yahan hai.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. CHECK constraints (paise ke niyam)
-- ---------------------------------------------------------------------
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "payments_cash_needs_collector" CHECK ("mode" <> 'cash' OR "collected_by" IS NOT NULL),
  ADD CONSTRAINT "payments_void_fields_together" CHECK (
    ("voided_at" IS NULL AND "voided_by" IS NULL AND "void_reason" IS NULL)
    OR ("voided_at" IS NOT NULL AND "voided_by" IS NOT NULL AND "void_reason" IS NOT NULL)
  );

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_amount_positive" CHECK ("amount" > 0);

ALTER TABLE "fee_installments"
  ADD CONSTRAINT "fee_installments_amount_due_non_negative" CHECK ("amount_due" >= 0),
  ADD CONSTRAINT "fee_installments_amount_paid_range" CHECK ("amount_paid" >= 0 AND "amount_paid" <= "amount_due");

ALTER TABLE "discounts"
  ADD CONSTRAINT "discounts_amount_non_negative" CHECK ("amount" >= 0 AND "value" >= 0);

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount_positive" CHECK ("amount" > 0);

-- ---------------------------------------------------------------------
-- 2. Partial unique indexes (NULL scope wale duplicates rokna)
--    PostgreSQL mein NULL unique check mein ginti nahi hota.
-- ---------------------------------------------------------------------
-- System role templates (institute_id NULL): ek key sirf ek baar
CREATE UNIQUE INDEX "roles_system_key_unique" ON "roles" ("key") WHERE "institute_id" IS NULL;
-- "Saari branches" wala role (branch_id NULL) ek user ko ek hi baar
CREATE UNIQUE INDEX "user_roles_all_branches_unique" ON "user_roles" ("user_id", "role_id") WHERE "branch_id" IS NULL;

-- ---------------------------------------------------------------------
-- 3. Partial index: sirf baaki (unpaid) EMI - dues list fast
-- ---------------------------------------------------------------------
CREATE INDEX "fee_installments_unpaid_due_date_idx" ON "fee_installments" ("due_date") WHERE "status" <> 'paid';

-- ---------------------------------------------------------------------
-- 4. Append-only triggers (finance + audit history kabhi badli/mitayi na ja sake)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION sw_block_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'APPEND_ONLY: % on table "%" is not allowed', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'P0001';
END;
$$;

CREATE TRIGGER "payment_allocations_append_only" BEFORE UPDATE OR DELETE ON "payment_allocations"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "receipts_append_only" BEFORE UPDATE OR DELETE ON "receipts"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "audit_logs_append_only" BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "gateway_events_no_delete" BEFORE DELETE ON "gateway_events"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "payments_no_delete" BEFORE DELETE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION sw_block_modification();
-- TRUNCATE row triggers ko bypass karta hai, isliye alag se band
CREATE TRIGGER "payments_no_truncate" BEFORE TRUNCATE ON "payments"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "payment_allocations_no_truncate" BEFORE TRUNCATE ON "payment_allocations"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "receipts_no_truncate" BEFORE TRUNCATE ON "receipts"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();
CREATE TRIGGER "gateway_events_no_truncate" BEFORE TRUNCATE ON "gateway_events"
  FOR EACH STATEMENT EXECUTE FUNCTION sw_block_modification();

-- gateway_events: sirf processed_at / payment_id (ek baar) set ho sakte hain
CREATE OR REPLACE FUNCTION sw_gateway_event_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.event_id IS DISTINCT FROM OLD.event_id
     OR NEW.event_type IS DISTINCT FROM OLD.event_type
     OR NEW.signature_valid IS DISTINCT FROM OLD.signature_valid
     OR NEW.payload IS DISTINCT FROM OLD.payload
     OR NEW.received_at IS DISTINCT FROM OLD.received_at
     OR (OLD.processed_at IS NOT NULL AND NEW.processed_at IS DISTINCT FROM OLD.processed_at)
     OR (OLD.payment_id IS NOT NULL AND NEW.payment_id IS DISTINCT FROM OLD.payment_id) THEN
    RAISE EXCEPTION 'APPEND_ONLY: gateway event fields are immutable' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "gateway_events_guard" BEFORE UPDATE ON "gateway_events"
  FOR EACH ROW EXECUTE FUNCTION sw_gateway_event_guard();

-- payments: paisa/student/account kabhi nahi badlega. Sirf status aur ek baar void.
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
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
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
CREATE TRIGGER "payments_guard" BEFORE UPDATE ON "payments"
  FOR EACH ROW EXECUTE FUNCTION sw_payment_guard();

-- NOTE (production): migrations ek alag "owner" role se chalengi aur app ek runtime role se,
-- jiske paas finance tables par DELETE/TRUNCATE privilege hi nahi hoga. Local dev mein ek hi
-- role hai, isliye upar ke triggers yeh suraksha dete hain.
