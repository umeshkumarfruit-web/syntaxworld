# Student app: auth flow

## App start

```
Splash ──(read secure storage)──> no refresh token ──> onboarding done? ── no ──> Onboarding ──> Login
                                                                         └─ yes ─> Login
       └─> refresh token found ──> GET /auth/me (refreshes if needed)
                                     ├─ student  ──> Home (5 tabs)
                                     ├─ trainer  ──> Trainer placeholder (Phase 7)
                                     └─ staff    ──> "Use the admin web panel" + logout
```

Route guards live in one pure function, `redirectFor()` in `lib/app/router.dart`, and are unit tested. Signed-out users can only open `/login`, `/register`, `/forgot-password`. All other screens are student-only.

## Tokens

- Access token (short-lived) + refresh token, stored only in `flutter_secure_storage` (Android Keystore-backed). Never in shared preferences, never logged.
- Every request gets `Authorization: Bearer <access>`.
- On 401: one refresh call for all waiting requests (a shared lock), so a rotated refresh token is never reused. The original requests are retried with the new token.
- Refresh rejected by the server → tokens cleared → back to login ("Your session has expired").
- Network failure during refresh → the student stays logged in; the screen shows a network error.
- Logout → `POST /auth/logout` (server revokes the session), then tokens are cleared even if the server is unreachable.

## Registration

1. Form: full name, mobile, optional email, DOB, address, branch (from `/public/branches`), guardian, password + confirm.
2. Client-side checks mirror the backend (mobile normalised to `+91XXXXXXXXXX`, password 10+ chars with a letter and a number).
3. `POST /auth/register`. The backend creates the user, the student profile, the primary guardian and the Student ID in one transaction, and rate-limits the endpoint (3 per 10 minutes).
4. The app logs in automatically and shows the Student ID.

## Forgot password

`POST /auth/forgot-password` always returns the same response (does not reveal whether an account exists). The student enters the reset code they received and a new password (`POST /auth/reset-password`). Delivery of the code by SMS/email depends on the backend notification setup.

## Other protections

- Android: `allowBackup=false`; release builds allow HTTPS only; debug builds allow plain HTTP only to `127.0.0.1`, `localhost`, `10.0.2.2` (and a LAN IP you add for Wi-Fi testing).
- Default passwords are never shown or hardcoded.
