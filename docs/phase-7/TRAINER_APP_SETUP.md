# Trainer app: setup and Android build

There is **one app** ("Syntax World"). On the login screen the user picks **Student** or **Trainer**.
Trainers cannot sign up in the app; the branch office creates them in the admin panel.

## 1. Start the API (PowerShell)

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npx prisma migrate deploy      # adds the Phase 7 column (staff photo); additive, no data loss
npm run build
npm start                      # http://127.0.0.1:4000/api/v1/health
```

## 2. Build the debug APK (PowerShell, not Git Bash)

Put the `--dart-define` values **in quotes**. Without quotes PowerShell/Flutter may drop them, and the app then
sends the default institute slug, so every login says "Incorrect email/phone or password".

```powershell
cd C:\CoachingERP\syntaxworld\apps\mobile
flutter pub get
flutter build apk --debug -t lib/main_dev.dart "--dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1" "--dart-define=INSTITUTE_SLUG=<your-institute-slug>"
adb install -r build\app\outputs\flutter-apk\app-debug.apk
```

If install fails with `INSTALL_FAILED_VERSION_DOWNGRADE`, run `adb uninstall com.syntaxworld.syntaxworld_mobile` first.

## 3. Which API address to use

| Device | API_BASE_URL | Extra step |
|---|---|---|
| Android emulator | `http://10.0.2.2:4000/api/v1` | none |
| Phone on USB | `http://127.0.0.1:4000/api/v1` | `adb reverse tcp:4000 tcp:4000` (repeat after every reconnect) |
| Phone on same Wi-Fi | `http://<PC-IP>:4000/api/v1` (find with `ipconfig`) | allow port 4000 in Windows Firewall (Private network); API must listen on `0.0.0.0` |

Release builds use `lib/main_prod.dart` and refuse a non-HTTPS API.

## 4. Location (trainer check-in)

`ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` are declared. Location is read **once**, only when the trainer taps
**Check in** / **Check out**, after an explanation dialog. There is no background location permission and no tracking.
On the emulator set a location from *Extended controls → Location*.
