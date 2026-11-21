# Phase 7 completion report: Trainer app

One Android app ("Syntax World") with **Student / Trainer** choice on the login screen (approved decision).
LMS content moves to Phase 8 (approved decision).

## Completed

- Backend: login type enforced before tokens (`loginAs`), own staff profile without salary, own photo (image-only,
  ownership checked, audited), trainer dashboard summary. Migration is additive (one nullable column).
- App, trainer mode (all English, Material 3, locale en_US):
  Dashboard (Employee ID, branch, courses, batches, today's classes, pending attendance, stats, notices, quick actions),
  My day check-in/out with one-shot location, My Batches + batch detail + roster, My Students (search, batch filter,
  paging) + privacy-safe student profile, Attendance (today, mark with review, duplicate-safe, read-only history and
  session detail), Timetable, Notifications, Notices, Learning (my courses + Coming soon), Profile (photo, change
  password, help, logout), Help/FAQ.
- Student mode from Phase 6 unchanged; routing keeps each mode in its own screens.
- Strings centralised in `apps/mobile/lib/l10n/strings.dart`; English-only scan test (0 Hindi/Hinglish/Devanagari).
- Tests: Flutter 44 passed, backend e2e 131 passed, analyzer clean, debug APK built and checked on the emulator.

## Pending / not in scope

| Item | When |
|---|---|
| Study materials, tests, assignments, lectures (APIs + screens) | Phase 8 (needs approval) |
| Classroom field, class cancel/reschedule | Backend model missing |
| Push notifications (FCM) | Later phase; in-app list works |
| Per-branch branding, Razorpay, bank accounts, separate builds | Future, not implemented (as instructed) |
| Hand-check: location explanation dialog, check-in without location, photo upload, real phone | Next test round |
| Release signing key + Play Store build | Before launch |

## Commits

| Commit | What |
|---|---|
| `247e748` | API: Phase 7 trainer APIs |
| `4e7e20c` | Mobile: Phase 7 trainer mode |
| (docs commit) | Phase 7 docs |

## Docs

TRAINER_APP_SETUP.md, TRAINER_LOGIN_GUIDE.md, TRAINER_API_INTEGRATION.md, TRAINER_ATTENDANCE_WORKFLOW.md,
TRAINER_LEARNING_MATERIAL.md, TRAINER_PERMISSIONS.md, TRAINER_APP_TEST_REPORT.md.

## Next

Phase 8 (LMS) has **not** been started. Waiting for approval.
