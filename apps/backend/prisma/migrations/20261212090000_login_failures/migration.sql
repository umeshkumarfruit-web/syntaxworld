-- Login lock per (user + IP): koi bahar se kisi ka account lock nahi kar sakta
CREATE TABLE "login_failures" (
    "user_id" UUID NOT NULL,
    "ip_hash" CHAR(64) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "login_failures_pkey" PRIMARY KEY ("user_id","ip_hash")
);

CREATE INDEX "login_failures_updated_at_idx" ON "login_failures"("updated_at");

ALTER TABLE "login_failures" ADD CONSTRAINT "login_failures_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
