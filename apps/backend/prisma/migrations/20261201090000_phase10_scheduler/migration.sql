-- Phase 10 step 2: scheduler (sirf additive)

CREATE TYPE "JobRunStatus" AS ENUM ('running', 'success', 'failed');

CREATE TABLE "scheduled_job_runs" (
    "id" BIGSERIAL NOT NULL,
    "job" VARCHAR(60) NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "status" "JobRunStatus" NOT NULL,
    "processed" INTEGER NOT NULL DEFAULT 0,
    "error" VARCHAR(1000),
    CONSTRAINT "scheduled_job_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "scheduled_job_runs_job_started_at_idx" ON "scheduled_job_runs"("job", "started_at");

-- Reminder duplicate na jaaye
ALTER TABLE "notification_events" ADD COLUMN "dedupe_key" VARCHAR(160);
CREATE UNIQUE INDEX "notification_events_dedupe_key_key" ON "notification_events"("dedupe_key");

-- Scheduled announcements: notification kab gaya
ALTER TABLE "announcements" ADD COLUMN "notified_at" TIMESTAMPTZ(6);
-- Jo pehle se publish ho chuke hain unhe "bhej diya" maano, taaki scheduler purane announcements
-- ka notification dobara na bheje
UPDATE "announcements" SET "notified_at" = "publish_at" WHERE "publish_at" <= now();
