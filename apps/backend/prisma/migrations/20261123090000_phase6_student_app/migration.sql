-- Phase 6: student app (admission requests, attendance correction requests). Additive only.
-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('pending', 'approved', 'rejected', 'cancelled');

-- CreateTable
CREATE TABLE "admission_requests" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "batch_id" UUID,
    "note" VARCHAR(500),
    "status" "RequestStatus" NOT NULL DEFAULT 'pending',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(500),
    "enrollment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "admission_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_correction_requests" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "current_status" "StudentAttendanceStatus" NOT NULL,
    "requested_status" "StudentAttendanceStatus" NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'pending',
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" VARCHAR(300),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_correction_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "admission_requests_institute_id_branch_id_status_idx" ON "admission_requests"("institute_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "admission_requests_student_id_idx" ON "admission_requests"("student_id");

-- CreateIndex
CREATE INDEX "attendance_correction_requests_institute_id_branch_id_statu_idx" ON "attendance_correction_requests"("institute_id", "branch_id", "status");

-- CreateIndex
CREATE INDEX "attendance_correction_requests_student_id_idx" ON "attendance_correction_requests"("student_id");

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_institute_id_student_id_fkey" FOREIGN KEY ("institute_id", "student_id") REFERENCES "student_profiles"("institute_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_institute_id_course_id_fkey" FOREIGN KEY ("institute_id", "course_id") REFERENCES "courses"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_institute_id_batch_id_fkey" FOREIGN KEY ("institute_id", "batch_id") REFERENCES "batches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admission_requests" ADD CONSTRAINT "admission_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "attendance_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_institute_id_student_id_fkey" FOREIGN KEY ("institute_id", "student_id") REFERENCES "student_profiles"("institute_id", "user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- One pending request at a time (student+course / session+student)
CREATE UNIQUE INDEX "admission_requests_one_pending" ON "admission_requests"("student_id", "course_id") WHERE "status" = 'pending';
CREATE UNIQUE INDEX "attendance_correction_requests_one_pending" ON "attendance_correction_requests"("session_id", "student_id") WHERE "status" = 'pending';
ALTER TABLE "attendance_correction_requests" ADD CONSTRAINT "attendance_correction_requests_change_chk" CHECK ("current_status" <> "requested_status");
