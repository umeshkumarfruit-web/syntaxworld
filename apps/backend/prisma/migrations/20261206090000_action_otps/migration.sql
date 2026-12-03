-- Branch / admin account delete se pehle Super Admin ke WhatsApp par OTP. Sirf additive.
CREATE TABLE "action_otps" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "target_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "action_otps_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "action_otps_user_id_action_target_id_created_at_idx"
  ON "action_otps"("user_id", "action", "target_id", "created_at");
