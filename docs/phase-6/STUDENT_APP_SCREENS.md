# Student app screens

Every screen supports pull-to-refresh (where it lists data), a loading state, an error state with **Try again**, and an empty state that explains what to do next. No screen shows sample or placeholder data.

| Route | Screen | Data source | Notes |
|---|---|---|---|
| `/splash` | Splash | secure storage + `/auth/me` | Restores the session |
| `/onboarding` | Onboarding (3 pages) | none | Shown once; flag `sw_onboarding_done` |
| `/login` | Login | `POST /auth/login` | Email or mobile + password |
| `/register` | Create account | `GET /public/branches`, `POST /auth/register` | Shows the new Student ID, then logs in |
| `/forgot-password` | Reset password | `/auth/forgot-password`, `/auth/reset-password` | Same reply whether or not the account exists |
| `/home` (tab) | Home | profile, batches, holidays, fees, attendance, notices, unread count | Student ID card, today's/next class, stats, fee summary, notices, quick actions |
| `/courses` (tab) | Courses | `GET /courses?q=` | Search, paging |
| `/courses/:id` | Course detail | `/courses/:id`, `/me/courses/:id/batches` | Modules, open batches, fee plans, **Request admission** |
| `/admission-requests` | My admission requests | `/me/admission-requests` | Status, branch reply, cancel pending |
| `/attendance` (tab) | Attendance | `/me/attendance?from&to`, `/me/attendance-corrections` | Overall %, by batch, month calendar, history, request correction |
| `/learning` (tab) | Learning | `/batches`, `/courses/:id` | Enrolled courses + modules; LMS sections "Coming soon" |
| `/profile` (tab) | Profile | `/me/profile`, `/files` | Photo, address edit; ID/branch/batch read-only; logout |
| `/change-password` | Change password | `POST /auth/change-password` | Same password rules as the backend |
| `/my-batch` | My batch | `/batches`, `/batches/:id` | Course, trainer, dates, days, timing |
| `/timetable` | Timetable | batches + `/holidays` | Weekly table + next 14 days, holidays marked |
| `/fees` | Fees and payments | `/me/fees`, `/payments/:id/receipt.pdf` | Breakdown, discount, installments, history, receipt PDF share |
| `/notifications` | Notifications | `/me/notifications` | Paging, mark read, mark all read |
| `/announcements` | Notices | `/me/announcements` | Institute / branch / batch notices |
| `/support` | Help and support | `/me/support` | Branch phone/address from backend, call button, FAQ, app version |
| `/trainer` | Trainer placeholder | none | "Trainer app comes in the next phase" |
| `/unsupported` | Staff account | none | Staff are told to use the web panel |

Bottom navigation: **Home · Courses · Attendance · Learning · Profile** (each tab keeps its scroll/state).
