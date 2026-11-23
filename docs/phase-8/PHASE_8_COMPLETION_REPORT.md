# Phase 8 completion report: LMS

## Delivered
- **Backend** (`src/lms`): modules, lessons (video, PDF, text, link), study materials, question bank, tests and quizzes with server-side timing and auto-evaluation, manual grading, assignments with versions and review, lesson progress, course completion rules, certificates (PDF and public verification), notifications, read-only reports, and signed media links with HTTP Range.
- **Mobile, student**: My Learning dashboard, course outline with completion checklist, lesson player (video resume and real watch-time tracking, PDF and link open), materials, tests and quizzes (tabs, start confirmation, server timer, question navigator, auto-submit, results), assignments (submit and resubmit files and text, feedback), certificates (share PDF).
- **Mobile, trainer**: course and batch workspace with lessons (create, upload with progress, publish), materials, question bank, test and quiz builder, attempts and grading, assignments and submission review, student progress.
- **Admin web**: `/learning`, branch-wise and course-wise learning reports with CSV export (read-only, branch-scoped).
- **Docs**: architecture and models, API, workflows (grading, progress, completion, certificates), local dev guide, test report.

## Commits
- `d6d84fb` backend · `ad3b8c2` mobile · `1c5ee5c` admin web · docs (this folder)

## Constraints kept
- English-only UI (centralized in `lib/l10n/lms_strings.dart`; `english_only_test` passes; the API rejects Indic-script text).
- Existing data is safe: the migration is additive only and guarded. No reset. No duplicate tables or endpoints (the existing `questions`, `assessments` and `assignments` tables were extended).
- No direct database or storage access from the apps, and no storage keys in the apps.
- Answer keys are never sent to students during a test. The device clock is not trusted. No invasive monitoring.
- Marks use `Decimal` only.
- Not built (future phases): Razorpay, bank account forms, branch-specific app builds or branding.

## Action needed on the existing dev database
```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npx prisma migrate deploy
npx prisma db seed
```

## Known limits / next steps
- PDFs open in the phone's PDF viewer through an expiring link (no in-app PDF viewer).
- Video is progressive MP4 (no adaptive streaming or DRM). Downloads are allowed only when the material is marked downloadable.
- Completion rules are edited through the API (`PATCH /lms/courses/:id/settings`). An admin UI for them can come later.
