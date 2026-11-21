# Trainer app test report (Phase 7)

Date: 2026-11-21. PC: Windows 11, 8 GB RAM. Emulator: Pixel (Android, 1080x2400).

## Automated

| Suite | Result |
|---|---|
| `flutter analyze` | No issues |
| `flutter test` | **44 passed** (was 30 in Phase 6) |
| Backend e2e (`npm run test:e2e`) | **131 passed**, 13 suites (126 old + 5 new in `phase7-trainer-app.e2e-spec.ts`) |

New Flutter tests:
- `trainer_test.dart`: staff profile / summary / session / student attendance parsing, holiday handling, check-in body
  (6-decimal coordinates, UTC time, no location when declined), `loginAs` sent and stored, cleared on logout,
  wrong account type stores nothing, mark-attendance widget (review before submit, correct statuses sent,
  duplicate → clear message).
- `auth_flow_test.dart`: routing by login type: trainer only in `/t/...` + shared screens, student blocked from `/t/...`,
  stored "trainer" mode without the trainer role cannot open the trainer area.
- `widget_test.dart`: Trainer toggle hides "Create account", sends `loginAs`, shows `WRONG_ACCOUNT_TYPE`.
- `english_only_test.dart`: scans every string literal in `lib/` for Devanagari and common Hindi/Hinglish words. **0 found.**

New backend e2e: login type enforcement (no session on mismatch, wrong password still 401, invalid value 400),
staff profile without salary, photo ownership + image-only, dashboard summary, duplicate attendance 409,
student/admin blocked from trainer summary, branch isolation (other branch batch/students/attendance 404,
correction/staff/payments 403, past date `ONLY_TODAY`), student contact data hidden.

## Manual on emulator (trainer demo account)

| Check | Result |
|---|---|
| Login screen Student/Trainer toggle, trainer hint, no "Create account" | OK |
| Trainer login → Dashboard (Employee ID, branch, course, batch, today's class, stats) | OK (real data) |
| My Batches list and batch detail (roster, "Classroom: Not recorded", Attendance marked) | OK |
| Attendance Today + History (real sessions) | OK |
| Submitted session read-only with correction note | OK |
| Student profile (attendance %, recent classes, privacy note, no phone/address) | OK |
| My students list with search | OK |
| Check out with location (one-shot; location icon disappears right after) | OK |
| Profile (no salary, admin-managed note, change password, help, logout) | OK |

Bugs found on the emulator and fixed:
1. **Check-in/out failed "Request validation failed"**: GPS gives more than 6 decimals; the API allows 6. The app now rounds
   coordinates (test added) and sends client time in UTC.
2. Dashboard tile "Classes marked this month" overflowed by 6 px → label "Marked this month", taller tiles.
3. Photo camera button covered the initials → button moved outside the avatar.
4. "of 1 classes" → "of 1 class".

Not hand-checked on the device (covered by code/tests only): location explanation dialog (permission was already granted),
check in without location, photo upload, Learning tab screen, Help screen, a real phone over USB/Wi-Fi.

Note for building: an APK built without quoted `--dart-define` values silently used the default institute slug,
so logins failed. See TRAINER_APP_SETUP.md.
