# Phase 6 completion report: Student Android app

## Completed

- Backend: self-registration with Student ID, public branch list, own attendance, support contacts, course availability, admission requests and attendance-correction requests (student + branch admin), approval through existing enrollment and audited attendance correction. Migration is additive.
- Admin web: **Student requests** page (approve with batch + fee plan, reject with reason).
- Flutter app (all English): splash, onboarding once, login, register, forgot password, 5-tab shell, home dashboard, courses + admission request, attendance calendar + corrections, learning foundation, profile (photo, address, change password, logout), my batch, timetable, fees + receipt PDF share, notifications, notices, help.
- Security: backend-enforced scoping, secure token storage, single-flight refresh, logout revoke, no tokens/passwords in logs, HTTPS-only release builds, no card data.
- Tests: 30 Flutter tests, 126 backend e2e, analyzer clean, debug APK built, emulator check.

## Pending / not in scope

| Item | When |
|---|---|
| LMS content (lectures, notes, tests, assignments) | Phase 8 |
| Push notifications (FCM) | Later phase; in-app list works |
| Online fee payment gateway | Not planned yet |
| Classroom field on batch | Backend field missing |
| Release signing key + Play Store build | Before launch |
| Hand-check: timetable, my batch, correction submit, photo upload, phone over USB/Wi-Fi | Next test round |

## Commits

| Commit | What |
|---|---|
| `c03ce9f` | API: Phase 6 student app APIs |
| `ce6e000` | Web: Student requests page |
| `82f8d6d` | API: UPI reference for students, hide approver email |
| `ac78005` | Mobile: Phase 6 student app |
| (docs commit) | Phase 6 docs |

## Next

Phase 7: Trainer app (waiting for approval).
