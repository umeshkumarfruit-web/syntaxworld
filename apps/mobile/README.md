# apps/mobile — SyntaxWorld Android app (Flutter)

Ek hi Flutter app Students aur Trainers dono ke liye. Login ke baad role ke hisaab se interface khulta hai.

- Architecture: feature-first (`lib/features/<feature>/{data,domain,presentation}`)
- State: Riverpod 3 · Navigation: GoRouter (role redirect) · API: Dio · Tokens: flutter_secure_storage
- UI: Flutter 3.50 `material_ui` package · Theme: SyntaxWorld design tokens (`lib/app/theme/`)

## Phone par chalana (USB)
```powershell
cd C:\CoachingERP\syntaxworld
npm run backend:dev                       # API 127.0.0.1:4000
adb reverse tcp:4000 tcp:4000             # phone ka 127.0.0.1:4000 = PC ka backend
cd apps\mobile
flutter run -t lib/main_dev.dart
```
Doosra institute / URL: `--dart-define=INSTITUTE_SLUG=... --dart-define=API_BASE_URL=...`.
Release: `flutter build apk -t lib/main_prod.dart --dart-define=API_BASE_URL=https://...` (HTTPS zaroori).

## Kya bana (M6)
| Hissa | File |
|---|---|
| Login (email/phone + password, device UID) | `features/auth/` |
| Session restore, logout, session expire par login screen | `auth_controller.dart` |
| Dio + Bearer + **single-flight refresh** (do refresh kabhi nahi, warna backend session band karta hai) | `core/api/api_client.dart` |
| Tokens Android Keystore-backed secure storage mein; `allowBackup=false` | `core/storage/token_store.dart` |
| Paisa string -> paise int (double kabhi nahi), ₹ Indian grouping | `core/utils/money.dart` (+ `test/money_test.dart`) |
| Student Home: baaki fees, agli EMI, overdue | `features/student_home/` |
| Meri fees: EMI schedule, payments, receipt no. | `features/student_fees/` |
| Trainer home (placeholder, M7 mein attendance) | `features/trainer_home/` |

Network: release build sirf HTTPS; debug build mein sirf `127.0.0.1`/`localhost`/`10.0.2.2` par http
(`android/app/src/{main,debug}/res/xml/network_security_config.xml`).

## Build note (is PC par)
Avast HTTPS scanning ki wajah se Gradle ko Avast root certificate chahiye. `JAVA_TOOL_OPTIONS` jis
`C:\src\java-truststore\cacerts` ko point karta hai, usme JDK ke default certs + Windows wala
current Avast root (`avast-root-current.cer`) hain. Avast reinstall ho toh yeh cert dobara add karna padega.

Checks: `flutter analyze` (0 issues) · `flutter test` · `flutter build apk --debug -t lib/main_dev.dart`.
