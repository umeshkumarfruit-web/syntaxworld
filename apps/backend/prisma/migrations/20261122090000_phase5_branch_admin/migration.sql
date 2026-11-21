-- Phase 5: employees (receptionist/accountant), announcement audience, staff shift timing
ALTER TYPE "StaffType" ADD VALUE IF NOT EXISTS 'receptionist';
ALTER TYPE "StaffType" ADD VALUE IF NOT EXISTS 'accountant';

CREATE TYPE "AnnouncementAudience" AS ENUM ('all', 'students', 'staff');
ALTER TABLE "announcements" ADD COLUMN "audience" "AnnouncementAudience" NOT NULL DEFAULT 'all';

ALTER TABLE "institute_settings" ADD COLUMN "staff_shift_start" VARCHAR(5) NOT NULL DEFAULT '09:00';
ALTER TABLE "institute_settings" ADD COLUMN "late_grace_min" INTEGER NOT NULL DEFAULT 10;
ALTER TABLE "institute_settings" ADD CONSTRAINT "institute_settings_shift_chk"
  CHECK ("staff_shift_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND "late_grace_min" BETWEEN 0 AND 240);
