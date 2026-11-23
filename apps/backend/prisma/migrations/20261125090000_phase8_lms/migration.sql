-- Phase 8 LMS. Safety: questions table is restructured into a reusable bank; abort if it holds data.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "questions") THEN
    RAISE EXCEPTION 'questions table is not empty - migrate existing questions manually before Phase 8';
  END IF;
END $$;

/*
  Warnings:

  - You are about to drop the column `assessment_id` on the `questions` table. All the data in the column will be lost.
  - You are about to drop the column `position` on the `questions` table. All the data in the column will be lost.
  - Added the required column `course_id` to the `questions` table without a default value. This is not possible if the table is not empty.
  - Added the required column `created_by` to the `questions` table without a default value. This is not possible if the table is not empty.
  - Added the required column `institute_id` to the `questions` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updated_at` to the `questions` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "CourseLevel" AS ENUM ('beginner', 'intermediate', 'advanced');

-- CreateEnum
CREATE TYPE "LessonType" AS ENUM ('video', 'pdf', 'text', 'link');

-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('easy', 'medium', 'hard');

-- CreateEnum
CREATE TYPE "BankStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('submitted', 'under_review', 'reviewed', 'returned');

-- AlterEnum
ALTER TYPE "AssessmentStatus" ADD VALUE 'archived';

-- AlterEnum
ALTER TYPE "CounterType" ADD VALUE 'certificate';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'learning';

-- AlterEnum
ALTER TYPE "QuestionType" ADD VALUE 'long_answer';

-- DropForeignKey
ALTER TABLE "questions" DROP CONSTRAINT "questions_assessment_id_fkey";

-- DropIndex
DROP INDEX "questions_assessment_id_position_key";

-- AlterTable
ALTER TABLE "assessment_attempts" ADD COLUMN     "auto_submitted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "deadline_at" TIMESTAMPTZ(6),
ADD COLUMN     "graded_at" TIMESTAMPTZ(6),
ADD COLUMN     "graded_by" UUID,
ADD COLUMN     "passed" BOOLEAN,
ADD COLUMN     "percentage" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "assessments" ADD COLUMN     "immediate_feedback" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "module_id" UUID,
ADD COLUMN     "published_at" TIMESTAMPTZ(6),
ADD COLUMN     "show_answers" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "assignment_submissions" ADD COLUMN     "graded_by" UUID,
ADD COLUMN     "is_late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "SubmissionStatus" NOT NULL DEFAULT 'submitted',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "assignments" ADD COLUMN     "allow_late" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allow_resubmit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "course_id" UUID,
ADD COLUMN     "module_id" UUID,
ADD COLUMN     "published_at" TIMESTAMPTZ(6),
ADD COLUMN     "status" "PublishStatus" NOT NULL DEFAULT 'draft';

-- AlterTable
ALTER TABLE "attempt_answers" ADD COLUMN     "feedback" VARCHAR(1000),
ADD COLUMN     "graded_at" TIMESTAMPTZ(6),
ADD COLUMN     "graded_by" UUID,
ADD COLUMN     "is_correct" BOOLEAN;

-- AlterTable
ALTER TABLE "course_modules" ADD COLUMN     "batch_id" UUID,
ADD COLUMN     "deleted_at" TIMESTAMPTZ(6),
ADD COLUMN     "description" TEXT,
ADD COLUMN     "objectives" TEXT,
ADD COLUMN     "status" "PublishStatus" NOT NULL DEFAULT 'published',
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "courses" ADD COLUMN     "completion_rules" JSONB,
ADD COLUMN     "level" "CourseLevel",
ADD COLUMN     "objectives" TEXT;

-- AlterTable
ALTER TABLE "learning_materials" ADD COLUMN     "lesson_id" UUID;

-- AlterTable
ALTER TABLE "questions" DROP COLUMN "assessment_id",
DROP COLUMN "position",
ADD COLUMN     "answer_key" TEXT,
ADD COLUMN     "branch_id" UUID,
ADD COLUMN     "course_id" UUID NOT NULL,
ADD COLUMN     "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" UUID NOT NULL,
ADD COLUMN     "difficulty" "Difficulty" NOT NULL DEFAULT 'medium',
ADD COLUMN     "institute_id" UUID NOT NULL,
ADD COLUMN     "module_id" UUID,
ADD COLUMN     "status" "BankStatus" NOT NULL DEFAULT 'active',
ADD COLUMN     "topic" VARCHAR(120),
ADD COLUMN     "updated_at" TIMESTAMPTZ(6) NOT NULL;

-- CreateTable
CREATE TABLE "assessment_questions" (
    "assessment_id" UUID NOT NULL,
    "question_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "marks" DECIMAL(6,2) NOT NULL,
    "negative_marks" DECIMAL(6,2) NOT NULL DEFAULT 0,

    CONSTRAINT "assessment_questions_pkey" PRIMARY KEY ("assessment_id","question_id")
);

-- CreateTable
CREATE TABLE "assignment_attachments" (
    "assignment_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,

    CONSTRAINT "assignment_attachments_pkey" PRIMARY KEY ("assignment_id","file_id")
);

-- CreateTable
CREATE TABLE "assignment_submission_files" (
    "submission_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,

    CONSTRAINT "assignment_submission_files_pkey" PRIMARY KEY ("submission_id","file_id")
);

-- CreateTable
CREATE TABLE "lessons" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "module_id" UUID NOT NULL,
    "batch_id" UUID,
    "title" VARCHAR(200) NOT NULL,
    "description" TEXT,
    "lesson_type" "LessonType" NOT NULL,
    "body" TEXT,
    "file_id" UUID,
    "external_url" VARCHAR(500),
    "duration_sec" INTEGER,
    "estimated_min" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "status" "PublishStatus" NOT NULL DEFAULT 'draft',
    "published_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "lessons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lesson_progress" (
    "student_id" UUID NOT NULL,
    "lesson_id" UUID NOT NULL,
    "position_sec" INTEGER NOT NULL DEFAULT 0,
    "watched_sec" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completed_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "lesson_progress_pkey" PRIMARY KEY ("student_id","lesson_id")
);

-- CreateTable
CREATE TABLE "course_completions" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "course_completions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "institute_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "completion_id" UUID NOT NULL,
    "certificate_no" VARCHAR(40) NOT NULL,
    "verify_code" VARCHAR(32) NOT NULL,
    "issued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issued_by" UUID NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assessment_questions_question_id_idx" ON "assessment_questions"("question_id");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_questions_assessment_id_position_key" ON "assessment_questions"("assessment_id", "position");

-- CreateIndex
CREATE INDEX "lessons_module_id_position_idx" ON "lessons"("module_id", "position");

-- CreateIndex
CREATE INDEX "lessons_institute_id_course_id_status_idx" ON "lessons"("institute_id", "course_id", "status");

-- CreateIndex
CREATE INDEX "lessons_batch_id_idx" ON "lessons"("batch_id");

-- CreateIndex
CREATE INDEX "lesson_progress_lesson_id_idx" ON "lesson_progress"("lesson_id");

-- CreateIndex
CREATE INDEX "course_completions_institute_id_course_id_idx" ON "course_completions"("institute_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "course_completions_student_id_course_id_key" ON "course_completions"("student_id", "course_id");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_completion_id_key" ON "certificates"("completion_id");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_verify_code_key" ON "certificates"("verify_code");

-- CreateIndex
CREATE INDEX "certificates_student_id_idx" ON "certificates"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "certificates_institute_id_certificate_no_key" ON "certificates"("institute_id", "certificate_no");

-- CreateIndex
CREATE INDEX "assignment_submissions_student_id_idx" ON "assignment_submissions"("student_id");

-- CreateIndex
CREATE INDEX "assignments_course_id_idx" ON "assignments"("course_id");

-- CreateIndex
CREATE INDEX "course_modules_batch_id_idx" ON "course_modules"("batch_id");

-- CreateIndex
CREATE INDEX "learning_materials_lesson_id_idx" ON "learning_materials"("lesson_id");

-- CreateIndex
CREATE INDEX "questions_institute_id_course_id_status_idx" ON "questions"("institute_id", "course_id", "status");

-- CreateIndex
CREATE INDEX "questions_branch_id_idx" ON "questions"("branch_id");

-- AddForeignKey
ALTER TABLE "course_modules" ADD CONSTRAINT "course_modules_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "learning_materials" ADD CONSTRAINT "learning_materials_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "course_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_institute_id_course_id_fkey" FOREIGN KEY ("institute_id", "course_id") REFERENCES "courses"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "course_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "questions" ADD CONSTRAINT "questions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_graded_by_fkey" FOREIGN KEY ("graded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attempt_answers" ADD CONSTRAINT "attempt_answers_graded_by_fkey" FOREIGN KEY ("graded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "course_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_attachments" ADD CONSTRAINT "assignment_attachments_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_attachments" ADD CONSTRAINT "assignment_attachments_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_graded_by_fkey" FOREIGN KEY ("graded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submission_files" ADD CONSTRAINT "assignment_submission_files_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "assignment_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assignment_submission_files" ADD CONSTRAINT "assignment_submission_files_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_institute_id_course_id_fkey" FOREIGN KEY ("institute_id", "course_id") REFERENCES "courses"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "course_modules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_institute_id_batch_id_fkey" FOREIGN KEY ("institute_id", "batch_id") REFERENCES "batches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lessons" ADD CONSTRAINT "lessons_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lesson_progress" ADD CONSTRAINT "lesson_progress_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_completions" ADD CONSTRAINT "course_completions_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_completions" ADD CONSTRAINT "course_completions_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_completions" ADD CONSTRAINT "course_completions_institute_id_course_id_fkey" FOREIGN KEY ("institute_id", "course_id") REFERENCES "courses"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "course_completions" ADD CONSTRAINT "course_completions_institute_id_batch_id_fkey" FOREIGN KEY ("institute_id", "batch_id") REFERENCES "batches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_institute_id_fkey" FOREIGN KEY ("institute_id") REFERENCES "institutes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_institute_id_branch_id_fkey" FOREIGN KEY ("institute_id", "branch_id") REFERENCES "branches"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "student_profiles"("user_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_institute_id_course_id_fkey" FOREIGN KEY ("institute_id", "course_id") REFERENCES "courses"("institute_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_completion_id_fkey" FOREIGN KEY ("completion_id") REFERENCES "course_completions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Only one in-progress attempt per student per assessment (blocks duplicate starts)
CREATE UNIQUE INDEX "assessment_attempts_one_in_progress" ON "assessment_attempts" ("assessment_id", "student_id") WHERE "status" = 'in_progress';

-- Marks sanity
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_marks_check" CHECK ("marks" > 0 AND "negative_marks" >= 0);
ALTER TABLE "questions" ADD CONSTRAINT "questions_marks_check" CHECK ("marks" > 0 AND "negative_marks" >= 0);
ALTER TABLE "assignment_submissions" ADD CONSTRAINT "assignment_submissions_marks_check" CHECK ("marks" IS NULL OR "marks" >= 0);
