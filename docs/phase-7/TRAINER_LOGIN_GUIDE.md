# Login as Student / Trainer

## Flow

1. The login screen shows **I am a: Student | Trainer** (Student selected by default).
2. Student mode shows "Create account". Trainer mode hides it and shows "Trainer accounts are created by your branch office."
3. The app sends `POST /auth/login` with `loginAs: "student" | "trainer"`.
4. The **backend** checks that the user really has that role **before** creating a session or tokens.
   - Wrong type → `403 WRONG_ACCOUNT_TYPE` ("This is not a trainer account. Choose "Student" to log in."). No session is created and the attempt is logged as `failed_login_wrong_type`.
   - Wrong password stays the generic `401 INVALID_CREDENTIALS` (the type check runs only after the password is correct, so the API does not reveal which accounts exist).
5. The chosen type is saved in secure storage (`sw_login_as`) and decides the home screen:
   - Trainer → `/t/home` (Dashboard, My Batches, Attendance, Learning, Profile)
   - Student → `/home` (Phase 6 student app)
   - Any other account (admin, accountant...) → "This app is for Syntax World students and trainers. Staff should use the admin web panel." + Log out
6. Logout clears tokens and the saved type.

`loginAs` is optional on the API, so the admin web panel and older clients work unchanged.

## Who can log in as a trainer

Only users with the **trainer** role, created by an admin in *Admin panel → Staff* (with a login account).
A person who is both a student and a trainer chooses at login; each mode only opens its own screens.

## Session

Same as Phase 6: access + refresh token in secure storage, single-flight refresh, expired session → back to login.
Forgot password uses the same OTP flow for both types.
