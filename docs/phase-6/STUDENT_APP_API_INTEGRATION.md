# Student app: API integration

Base URL: `<API_BASE_URL>` (for example `http://10.0.2.2:4000/api/v1`). All responses use the backend envelope `{ data }` or `{ data, meta }` (paged); errors are `{ error: { code, message, status } }`.

## Rules the app follows

- The app never sends a tenant, branch or student id to decide access. `/me/*` endpoints use the logged-in user from the token. Where the app sends an id (course, session, payment), the backend checks that it belongs to this student and answers 404 otherwise.
- Money is sent by the backend as decimal strings (`"16000.00"`). The app converts to integer paise for maths and never uses floating point for money.
- Every repository provider depends on the current user id, so all cached data is dropped on logout or account switch.

## APIs used

| Feature | Method + path |
|---|---|
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password`, `GET /auth/me` |
| Registration | `GET /public/branches?instituteSlug=` |
| Profile | `GET /me/profile`, `PATCH /me/profile` (address, photoFileId), `POST /files`, `GET /files/:id/content` |
| Courses | `GET /courses`, `GET /courses/:id`, `GET /me/courses/:id/batches` |
| Admission | `GET/POST /me/admission-requests`, `POST /me/admission-requests/:id/cancel` |
| Batches | `GET /batches`, `GET /batches/:id`, `GET /holidays?from=` |
| Fees | `GET /me/fees`, `GET /payments/:id/receipt.pdf` |
| Attendance | `GET /me/attendance?from&to`, `GET/POST /me/attendance-corrections` |
| Notifications | `GET /me/notifications`, `GET /me/notifications/unread-count`, `POST /me/notifications/:id/read`, `POST /me/notifications/read-all` |
| Notices | `GET /me/announcements` (published, own branch/batch only) |
| Support | `GET /me/support` |

## Verified scoping (real API, test database)

| Check | Result |
|---|---|
| Student downloads own receipt | 200, `application/pdf` |
| Student downloads another student's receipt | 404 |
| Student calls `/students`, `/attendance/sessions` | 403 |
| Student correction for another student's session | 404 |
| Admission request response | no staff email (approver hidden) |

## Missing APIs (for later phases)

| Needed for | Status |
|---|---|
| LMS: lectures, notes, tests, assignments | Phase 8 |
| Online payment (gateway order + webhook) | Not built; app shows "pay at branch" |
| Push notifications (FCM device token register) | Not built; in-app list only |
| Classroom / room on batch | Field does not exist |
| Student-requested profile changes (name, DOB, mobile) | Not built; office edits them |
