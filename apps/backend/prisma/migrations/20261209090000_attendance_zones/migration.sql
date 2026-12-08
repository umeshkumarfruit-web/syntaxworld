-- Attendance zones: Branch Admin / Developer admin panel se zone (center + range) banate hain,
-- students / staff / dono ke liye. Self check-in sirf zone ke andar se. Sirf additive.

CREATE TYPE "ZoneAudience" AS ENUM ('students', 'staff', 'both');

CREATE TABLE "attendance_zones" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "radius_m" INTEGER NOT NULL,
    "applies_to" "ZoneAudience" NOT NULL DEFAULT 'both',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_zones_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attendance_zones_radius_check" CHECK ("radius_m" BETWEEN 10 AND 5000)
);

CREATE INDEX "attendance_zones_branch_id_is_active_idx" ON "attendance_zones"("branch_id", "is_active");

ALTER TABLE "attendance_zones"
  ADD CONSTRAINT "attendance_zones_institute_id_branch_id_fkey"
  FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Nayi permission (deploy sirf migrate chalata hai, isliye yahin)
INSERT INTO "permissions" ("id", "key", "module", "description")
VALUES (gen_random_uuid(), 'attendance.zones.manage', 'attendance', 'Attendance zones (location + range) banana / badalna')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p ON p."key" = 'attendance.zones.manage'
WHERE r."is_system" = true AND r."institute_id" IS NULL
  AND r."key" IN ('super_admin', 'branch_admin', 'developer')
ON CONFLICT DO NOTHING;
