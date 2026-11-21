# Student app: test report (21 Nov 2026)

## Automated

| Suite | Command | Result |
|---|---|---|
| Flutter static analysis | `flutter analyze` (in `apps/mobile`) | No issues |
| Flutter unit + widget tests | `flutter test` | **30 / 30 passed** |
| Backend e2e (incl. Phase 6) | `npm run test:e2e` (in `apps/backend`) | **126 / 126 passed**, 12 suites |
| Admin web type check | `npx tsc --noEmit` | OK |
| Android debug build | `flutter build apk --debug -t lib/main_dev.dart …` | Built `app-debug.apk` |

### Flutter tests (`apps/mobile/test`)

| File | Covers |
|---|---|
| `validators_test.dart` | required, mobile normalisation (+91), email, password rules = backend, confirm, name |
| `parsing_test.dart` | profile, fees (paise-exact money, next installment, UPI ref, receipt), attendance (null % before first class), course, timetable from schedule + holidays, next class, error envelope / 401 / 403 / 429 / network |
| `auth_flow_test.dart` | secure token save/read/clear, onboarding flag, **single refresh for parallel 401s**, refresh rejected → logout, network error during refresh → stays logged in, logout revokes + clears even if server down, register payload (no Student ID sent), route guards (signed out / student / trainer / staff) |
| `widget_test.dart` | first launch onboarding → login validation → wrong password message (no token stored), onboarding shown once, register form validation blocks the server call |
| `money_test.dart` | money formatting (existing) |

### Backend e2e for Phase 6 (`test/phase6-student-app.e2e-spec.ts`)

Self-registration with branch + guardian + Student ID; admission request → branch admin approve (enrollment + fee account) / reject / cancel; duplicate request 409; batch from another branch 404; another student cannot see or cancel; correction request: own record only, same status 422, approval goes through audited correction; staff endpoints 403 for students.

## Manual check on the Android emulator (sw_pixel, API 36), backend on test DB

Login as the demo student (enrolled, 1 UPI payment, 10 attendance records):

| Screen | Result |
|---|---|
| Onboarding (first launch), login, register form | OK |
| Home: Student ID, batch, trainer, today's class, next class, 80% attendance, ₹16,000 pending, notices, quick actions | OK, real data |
| Courses list, course detail (batches, fee plan) | OK |
| Attendance: summary, November calendar colours, history | OK |
| Learning: enrolled course + "Coming soon" sections | OK |
| Profile: guardian, branch, batch, fee plan, change password / help / logout links | OK |
| Fees: breakdown, 3 installments, payment with UPI ref + receipt no. | OK |
| Receipt PDF: downloaded and Android share sheet opened (`receipt_RCP-KNP-2026-00005.pdf`) | OK |
| Notifications: "Admission approved", push disclaimer | OK |
| Help: branch from backend (address/phone "Not provided" because the branch has none), FAQ, version, server `10.0.2.2` | OK |
| My admission requests: approved request with branch reply | OK |
| App reaches backend via `10.0.2.2` (no `adb reverse`) | OK |

Bugs found and fixed during the run: login footer overflow on narrow screens; blank gap above grids (status-bar padding); course detail now shows "You are enrolled" instead of the request button (code fixed; not re-screenshotted). Note: a build run from Git Bash ignored `--dart-define`, so build from PowerShell (see run instructions).

### Not yet checked by hand (code is analyzed + partly unit tested)

- Timetable and My batch screens on a device (the emulator automation was unreliable; logic is unit tested).
- Submitting an attendance correction and uploading a profile photo from the app (backend paths are e2e tested).
- Forgot-password with a real reset code (needs SMS/email delivery configured).
- Physical phone over USB / Wi-Fi.
