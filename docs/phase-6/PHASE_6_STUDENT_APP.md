# Phase 6: Syntax World Student (Android app)

Flutter app for students. All in-app text is in English. Every rule (who can see what, which branch, which student) is enforced by the backend; the app only displays data.

## Stack

| Part | Choice |
|---|---|
| UI | Flutter 3.50, Material 3 (`material_ui`) |
| State | Riverpod 3 (Notifier / FutureProvider) |
| Navigation | GoRouter with `StatefulShellRoute` (5 tabs) |
| HTTP | Dio, with one shared refresh lock |
| Secure storage | `flutter_secure_storage` (Android Keystore) |
| Added in Phase 6 | `path_provider`, `share_plus` (receipt), `image_picker` (photo), `url_launcher` (call the branch) |

## Folder layout (`apps/mobile/lib`)

```
app/            config, router (guards + bottom nav), theme
core/           api client + helpers, errors, secure storage, utils (money, dates, validators)
shared/         common widgets, NamedRef model
features/
  onboarding/   splash + 3-page onboarding (first launch only)
  auth/         login, register, forgot/reset password, session
  dashboard/    Home tab
  courses/      list, detail, admission request, my requests
  attendance/   summary, month calendar, history, correction requests
  learning/     enrolled courses + syllabus; LMS sections "Coming soon" (Phase 8)
  profile/      profile, photo, address, change password
  batches/      my batch, timetable
  student_fees/ fees, installments, payments, receipt PDF
  notifications/ notifications + notices
  support/      branch contacts, FAQ, app version
  trainer_home/ placeholder (Trainer app = Phase 7)
```

## New backend work in Phase 6

| API | Purpose |
|---|---|
| `GET /public/branches` | Branch list for the registration form (names only) |
| `POST /auth/register` (extended) | Full self-registration; creates the student profile + guardian; backend creates the Student ID (`STU-<BRANCH>-<YEAR>-<00000>`) |
| `GET /me/attendance` | Own attendance: overall, month, by batch, records, pending corrections |
| `GET /me/support` | Institute + home branch contact details |
| `GET /me/courses/:id/batches` | Open batches and fee plans for a course in the student's branch |
| `GET/POST /me/admission-requests`, `POST …/:id/cancel` | Request admission (no direct activation) |
| `GET/POST /me/attendance-corrections` | Request an attendance correction (own records, last 30 days) |
| `GET /admission-requests`, `POST …/:id/approve|reject` | Branch admin decides (web: **Student requests** page) |
| `GET /attendance-correction-requests`, `POST …/:id/approve|reject` | Branch admin decides; approval goes through the normal audited correction |

Migration: `20261123090000_phase6_student_app` (additive: two new tables + one enum; no existing data changed).

## Admission flow

1. Student registers in the app and gets a Student ID (no batch yet).
2. Student opens a course and taps **Request admission** (optionally picks a batch).
3. Branch admin opens **Student requests** in the web panel, chooses batch and fee plan, approves.
4. Backend creates the enrollment + fee account in one transaction and notifies the student.
5. The app now shows the batch, timetable, fees and attendance.

## What is NOT in Phase 6 (honest list)

- Online fee payment (no gateway; the app never takes card/UPI details).
- Push notifications (FCM not configured; the in-app notification list works).
- Lectures, notes, tests, assignments (Phase 8; shown as "Coming soon", no sample content).
- Classroom name (not stored in the backend yet).
- Profile edits beyond address and photo (name, mobile, DOB, branch, batch are office-controlled).

See also: [screens](STUDENT_APP_SCREENS.md), [API integration](STUDENT_APP_API_INTEGRATION.md), [auth flow](STUDENT_APP_AUTH_FLOW.md), [test report](STUDENT_APP_TEST_REPORT.md), [completion report](PHASE_6_COMPLETION_REPORT.md).
