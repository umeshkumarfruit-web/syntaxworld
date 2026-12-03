-- Branch-wise courses: NULL = sab branches (Super Admin ka), set = sirf us branch ka course.

ALTER TABLE "courses" ADD COLUMN "branch_id" UUID;

CREATE INDEX "courses_institute_id_branch_id_idx" ON "courses"("institute_id", "branch_id");

ALTER TABLE "courses" ADD CONSTRAINT "courses_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Purane courses jo kisi Branch Admin ne banaye the -> usi branch ke ho jaayein.
-- Sirf tab jab: banane wala Super Admin nahi tha, uski ek hi branch hai,
-- aur course kisi doosri branch ke batch mein use nahi ho raha.
WITH creator AS (
    SELECT a."entity_id"::uuid AS course_id, a."actor_user_id" AS user_id
    FROM "audit_logs" a
    WHERE a."action" = 'course.created' AND a."entity_type" = 'course' AND a."actor_user_id" IS NOT NULL
),
ba_branch AS (
    SELECT ur."user_id", MIN(ur."branch_id"::text)::uuid AS branch_id
    FROM "user_roles" ur
    JOIN "roles" r ON r."id" = ur."role_id"
    WHERE r."key" = 'branch_admin' AND ur."branch_id" IS NOT NULL
    GROUP BY ur."user_id"
    HAVING COUNT(DISTINCT ur."branch_id") = 1
)
UPDATE "courses" c
SET "branch_id" = b."branch_id"
FROM creator cr
JOIN ba_branch b ON b."user_id" = cr."user_id"
WHERE c."id" = cr.course_id
  AND NOT EXISTS (
      SELECT 1 FROM "user_roles" ur2 JOIN "roles" r2 ON r2."id" = ur2."role_id"
      WHERE ur2."user_id" = cr.user_id AND r2."key" = 'super_admin'
  )
  AND NOT EXISTS (
      SELECT 1 FROM "batch_courses" bc JOIN "batches" bt ON bt."id" = bc."batch_id"
      WHERE bc."course_id" = c."id" AND bt."branch_id" <> b."branch_id"
  );
