# Trainer permissions and privacy

All checks are on the backend. Hiding a button in Flutter is only for a clean UI.

| A trainer CAN | A trainer CANNOT (server returns 403/404) |
|---|---|
| See own profile, Employee ID, branches, assigned courses and batches | See salary or other staff |
| Upload / remove own photo | Change name, mobile, branch or role |
| See students of assigned batches (name, Student ID, batches, attendance) | See student phone, address, guardians or fees |
| Mark today's attendance of an assigned batch once | Mark another branch's / unassigned batch, past dates, or edit submitted attendance |
| Check in / out for own day | Approve corrections, change batches, record payments |
| Read notifications and notices | Create trainer accounts (no self-registration) |

Verified by `apps/backend/test/phase7-trainer-app.e2e-spec.ts` (branch isolation, privacy, photo ownership,
login type, duplicate attendance).

Android permissions: INTERNET, ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION (foreground, only on tap).
Gallery access for the photo uses the system picker (no storage permission).
