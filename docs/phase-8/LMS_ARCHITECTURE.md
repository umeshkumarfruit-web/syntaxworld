# Phase 8 LMS: architecture and data model

## Overview

```
Trainer app (Flutter) ─┐
Student app (Flutter) ─┼── HTTPS /api/v1 ──> NestJS (src/lms) ──> Prisma ──> PostgreSQL
Admin web (Next.js) ───┘   (JWT, RBAC)          │
                                                └── Storage driver (local disk / S3-compatible)
Videos/PDFs ── signed link /api/v1/media/:token (HMAC, expires, HTTP Range) ── same storage driver
```

- The apps never talk to PostgreSQL or storage directly. No storage keys exist in the apps.
- Every rule (who can see or manage content, deadlines, scoring, completion) is enforced by the API. The apps only display what the API returns.
- One app with two modes (Student and Trainer), as built in Phase 7. The admin panel is read-only for LMS (reports).

## Backend modules (`apps/backend/src/lms`)

| File | Responsibility |
|---|---|
| `lms-scope.ts` | Who may manage or see content: batch scope, trainer assignments, student enrollments |
| `content.service.ts` | Modules, lessons, study materials, lesson progress, signed media links |
| `questions.service.ts` | Question bank (create, edit, archive; locked once used in a published test) |
| `assessments.service.ts` | Tests and quizzes: build, publish, attempts, server timer, auto-evaluation, manual grading |
| `assignments.service.ts` | Assignments, submissions with versions, review, grading, return for correction |
| `progress.service.ts` | Dashboard, completion rules, course completion, certificates (PDF, verification) |
| `reports.service.ts` | Read-only branch-wise and course-wise reports |
| `scoring.ts` | Pure scoring, deadline and shuffle functions (unit-tested) |
| `lms-staff.controller.ts` | `/lms/*` for trainers and admins |
| `lms-student.controller.ts` | `/lms/student/*` and the public certificate check |

## Scope rules

| Content | Who manages it | Who sees it |
|---|---|---|
| Course-wide (`batchId = null`) | Super Admin only | Students in any batch of that course |
| Batch content | Branch Admin of that batch's branch, or a trainer with an active `TrainerAssignment` for that batch (limited to the assignment's course if it has one) | Students with an active enrollment in that batch |

Students only ever see **published** items. A trainer from another batch gets `404` (the item looks like it does not exist).

## Data model (migration `20261125090000_phase8_lms`, additive)

New tables: `lessons`, `lesson_progress`, `assessment_questions`, `assignment_attachments`, `assignment_submission_files`, `course_completions`, `certificates`.

Extended tables:
- `courses`: `level`, `objectives`, `completion_rules` (JSON)
- `course_modules`: `batch_id`, `description`, `objectives`, `status`, soft delete
- `learning_materials`: `lesson_id`
- `questions`: now a reusable bank (`course_id`, `module_id`, `branch_id`, `topic`, `difficulty`, `status`, `answer_key`)
- `assessments`: `module_id`, `show_answers`, `immediate_feedback`, `published_at`
- `assessment_attempts`: `deadline_at`, `percentage`, `passed`, `auto_submitted`, grader
- `attempt_answers`: `is_correct`, `feedback`, grader
- `assignments`: `course_id`, `module_id`, `status`, `allow_resubmit`, `allow_late`
- `assignment_submissions`: `version`, `status`, `is_late`, grader

Database safety:
- All marks are `DECIMAL(8,2)`. CHECK constraints keep marks ≥ 0.
- A partial unique index allows only **one in-progress attempt** per student per test.
- Unique `(student_id, course_id)` on completions, and unique `(institute_id, certificate_no)` and `verify_code` on certificates.
- The migration aborts if the old `questions` table has data (nothing is dropped silently).

New permissions: `lessons.manage`, `lessons.read`, `questions.manage`, `certificates.issue`, `certificates.read`, `lms.reports.read`. Run `npx prisma db seed` once to add them to an existing database.
