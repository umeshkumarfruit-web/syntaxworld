-- Student branch par app se khud attendance (geofence). Sirf additive.
CREATE TYPE "AttendanceSource" AS ENUM ('trainer', 'self_checkin');

ALTER TABLE "student_attendance"
  ADD COLUMN "source" "AttendanceSource" NOT NULL DEFAULT 'trainer',
  ADD COLUMN "distance_m" INTEGER;
