# Trainer app: API integration

Base: `/api/v1`. Every response is `{ data }` (lists: `{ data, meta }`). Branch/batch scoping is done on the server.

## New in Phase 7

| Method | Path | Permission | Purpose |
|---|---|---|---|
| POST | `/auth/login` (+ `loginAs`) | public | Student/Trainer choice enforced before tokens |
| GET | `/me/staff-profile` | any staff login | Own profile: name, Employee ID, contact, roles, branches, assigned courses and batches. **No salary.** |
| PATCH | `/me/staff-profile` `{ photoFileId \| null }` | any staff login | Own photo only. File must be uploaded by the same user and be an image (`NOT_AN_IMAGE` 422). Audited `staff.photo_update`. |
| GET | `/me/trainer/summary` | `attendance.mark` + trainer role | Dashboard: totals (batches, students, today's classes, pending attendance, sessions this month) and each assigned batch with today's state (scheduled, holiday, session counts). |

DB change: `staff_profiles.photo_file_id` (nullable FK to `files`). Migration `20261124090000_phase7_staff_photo` is additive.

## Existing APIs used by the app

| Screen | API |
|---|---|
| My Batches / roster | `GET /batches/:id/students` (trainer sees only assigned batches) |
| My Students | `GET /students?q=&batchId=&page=` (assigned only; phone, address, guardians hidden) |
| Student profile | `GET /students/:id`, `GET /attendance/students/:id` |
| Mark attendance | `POST /attendance/sessions` (today only, assigned batch only, duplicate → 409 `SESSION_EXISTS`) |
| History / session | `GET /attendance/sessions?batchId=`, `GET /attendance/sessions/:id` |
| My day | `GET /attendance/me/today`, `POST /attendance/me/check-in`, `POST /attendance/me/check-out` |
| Timetable | `GET /batches` (scoped) |
| Notifications / notices | `GET /me/notifications`, `GET /announcements` |
| Photo upload | `POST /files` then `PATCH /me/staff-profile` |
| Change password | `POST /auth/change-password` |

## Missing on the backend (not invented in the app)

| Item | App shows |
|---|---|
| LMS APIs (materials, tests, assignments, lectures) | "Coming soon" (Phase 8) |
| Classroom field on batch | "Classroom: Not recorded" |
| Class cancel / reschedule | Not shown |
| Location rule for class attendance | Only the trainer's own day check-in uses location |
