-- Phase 10 step 1: notification foundation (sirf additive; koi data delete nahi)

CREATE TYPE "NotificationEventStatus" AS ENUM ('delivered', 'no_recipients', 'failed');

ALTER TYPE "NotificationCategory" ADD VALUE 'finance';
ALTER TYPE "NotificationCategory" ADD VALUE 'system';
ALTER TYPE "NotificationType" ADD VALUE 'security';
ALTER TYPE "NotificationType" ADD VALUE 'system';

-- Delivery log
CREATE TABLE "notification_events" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID,
    "template_key" VARCHAR(60) NOT NULL,
    "category" "NotificationCategory" NOT NULL,
    "audience" JSONB NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "status" "NotificationEventStatus" NOT NULL,
    "error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "notification_events_institute_id_created_at_idx" ON "notification_events"("institute_id", "created_at");
CREATE INDEX "notification_events_institute_id_branch_id_created_at_idx" ON "notification_events"("institute_id", "branch_id", "created_at");

-- notifications: naye columns. institute_id pehle NULL allowed, purane rows user se bharo, phir NOT NULL
ALTER TABLE "notifications"
  ADD COLUMN "institute_id" UUID,
  ADD COLUMN "branch_id" UUID,
  ADD COLUMN "template_key" VARCHAR(60),
  ADD COLUMN "event_id" UUID;

UPDATE "notifications" n SET "institute_id" = u."institute_id" FROM "users" u WHERE u."id" = n."user_id";

ALTER TABLE "notifications" ALTER COLUMN "institute_id" SET NOT NULL;

CREATE INDEX "notifications_institute_id_created_at_idx" ON "notifications"("institute_id", "created_at");
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "notification_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
