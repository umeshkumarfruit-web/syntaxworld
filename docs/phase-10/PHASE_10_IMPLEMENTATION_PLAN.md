# Phase 10: Notifications, analytics & reports (inspection report + plan)

> **Status: decisions ho gaye (2026-11-23), Phase 9 poora hone ke baad shuru hoga.**
> D0: pehle Phase 9 (M2–M11). D1: `@nestjs/schedule` haan. D3: `exceljs` haan. D4: salary manage = SA + accountant, BA sirf apni branch ka read. D5: roz 02:00 backup task ✅ register ho gaya (`scripts/register-backup-task.ps1`).
> Date: 2026-11-23
>
> **Decision D2 (user, 2026-11-23): Firebase/FCM use NAHI hoga.** Notifications sirf PostgreSQL mein (in-app).
> Iska matlab: app band ho toh phone par push alert nahi aayega; app kholne par / foreground mein
> unread count refresh (polling) se notification dikhega. Plan ke FCM, push token, push retry aur
> `firebase_messaging` wale hisse plan se hata diye gaye hain (section 3.1 aur 6 updated).
> D6 done: Branch Admin `rohitsyntaxworld@gmail.com` (BR01) ban gaya.

---

## 0. Sabse pehle: Phase 9 abhi adhoora hai ⚠️

| Phase 9 module | Status |
|---|---|
| M1 Branch payment gateway accounts | ✅ Bana + tested (commit nahi hua) |
| M2 Online payments (order, verify, webhook, reconcile) | ❌ Baaki |
| M3 Student app Pay Fees | ❌ Baaki |
| M4 Branch fee structures, late fee | ❌ Baaki |
| M5 Coupons / scholarships | ❌ Baaki |
| M6 Payment corrections + gateway refunds | ❌ Baaki |
| M7 Receipt upgrades + verification | ❌ Baaki |
| M8 Expense approval | ❌ Baaki |
| M9 **Salary** | ❌ Baaki ← Phase 10 section 7 se overlap |
| M10 Finance dashboards | ❌ Baaki ← Phase 10 analytics/finance reports se overlap |
| M11 Phase 9 docs | Partial |

Aapke Phase 9 niyam ke hisaab se *"Phase 10 se pehle explicit approval"* chahiye tha. Isliye ye decision aapka hai (**D0**, neeche dekho). Phase 10 ke finance reports sirf wahi data dikha sakte hain jo abhi hai: cash/UPI payments, refunds, expenses aur discounts. Online payments aur salary tab tak khaali rahenge jab tak M2 aur M9 nahi bante.

---

## 1. Kya pehle se bana hai (reuse hoga, dobara nahi banega)

### Notifications
| Feature | Kahan | Status |
|---|---|---|
| In-app notification table | `notifications` (userId, type, title, body, data, readAt) | ✅ |
| List, unread count, mark read, mark all read | `GET /me/notifications`, `/me/notifications/unread-count`, `POST /me/notifications/:id/read`, `/read-all` | ✅ |
| Preferences (channel × category) | `notification_preferences`, `GET/PUT /me/notification-preferences` | ✅ (sirf `in_app` par lagu hota hai) |
| Sender helpers | `NotificationsService.notifyUsers / notifyRoles` (opt-out respect karte hain) | ✅ |
| Triggers (18 jagah) | Announcement publish, LMS (material, assignment, test, result, grading, certificate), attendance correction, admission request → BA/SA, discount/void → SA | ✅ |
| Mobile: notification centre | `features/notifications` (Student + Trainer) | ✅ |
| Admin: notifications page + unread badge | `/notifications` | ✅ |
| Push tokens table | `push_tokens` (provider `fcm`) | ⚠️ Sirf table hai. Register API nahi, sender nahi |
| FCM / Firebase | backend aur Flutter dono mein | ❌ Kuch nahi |

### Announcements
| Feature | Status |
|---|---|
| Scope: institute / branch / batch; audience: all / students / staff | ✅ |
| Schedule (`publishAt`, max 90 din aage) | ✅ |
| BA sirf apni branch, SA institute-wide | ✅ |
| Student/trainer feed `GET /me/announcements` | ✅ |
| Publish par notification | ⚠️ **Sirf turant publish hone par.** Scheduled announcement ka time aane par notification nahi jaata (koi scheduler nahi hai) |
| Expiry date, status (draft/archived), "important" flag, read status | ❌ |
| SA ka **chuni hui kai branches** ko bhejna | ❌ (ya poora institute, ya ek branch) |
| Audience sirf trainers (staff mein BA/accountant bhi aate hain) | ❌ |

### Analytics (`/reports/*`)
| Endpoint | Kya deta hai | Status |
|---|---|---|
| `GET /reports/overview` | Branches, students, employees, courses, batches, today's attendance | ✅ |
| `GET /reports/trends` | Monthly attendance %, admissions, enrollments, collection | ✅ |
| `GET /reports/branches` | Branch-wise students, enrollments, admissions, trainers, collected, pending | ✅ |
| `GET /reports/finance` | Collected, refunded, net, voided, pending, overdue, by mode, by branch, monthly | ✅ |
| `GET /reports/academic` | Course-wise enrollments, batch data | ✅ |
| `GET /lms/reports/summary`, `/courses` | Learning reports | ✅ (Phase 8) |
| Admin pages: Dashboard, Reports, Financial overview, Learning | ✅ Charts real API se |
| Batch-wise distribution, trainer strength per branch on dashboard, activity summary, course/batch filters | ⚠️ Partial |

### Reports / export
- Admin mein **CSV export sirf current page ka** hai (browser side, `lib/csv.ts`).
- Server-side report generation, PDF report, Excel (.xlsx): ❌ Koi library nahi hai. Receipt PDF ke liye ek chhota custom PDF generator hai (sirf text).

### Salary
- `salary_records` table + `salary.read/manage` permissions + staff `monthlySalary` (sirf SA dekh sakta hai). **API/UI nahi hai.** (Phase 9 M9)

### Audit & activity
| Feature | Status |
|---|---|
| `audit_logs` append-only (DB trigger), secret keys scrub hote hain | ✅ |
| ~75 action types (auth, students, staff, roles, fees, payments, attendance, LMS, gateway...) | ✅ |
| `activity_logs` (login, failed login, logout, token reuse) | ✅ |
| `GET /audit-logs` + admin "Admin activity" page | ✅ |
| Gaps: admin ka student edit, staff update, batch/course update, enrollment change, branch update, refund approve/reject/paid ke alag actions, fee plan update | ⚠️ Har ek code mein verify karke bharna hai |
| `module` field, security-event alerts SA ko | ❌ |

### Backup
- `scripts/backup-db.ps1` (pg_dump custom format, verify, keep 14) aur `restore-db.ps1` (hamesha NAYE DB mein, kabhi overwrite nahi) ✅. Docs: `docs/phase-3/10-backup-restore.md` ✅
- Scheduled backup, backup history/status, failure log, encrypted/offsite copy: ❌

### Scheduler
- Backend mein koi cron/queue library nahi hai (`@nestjs/schedule`, BullMQ: kuch nahi). Isliye fee due reminders, upcoming class reminders, scheduled announcement notifications aur push retry abhi possible nahi hain.

---

## 2. Inspection mein mile issues (sirf report kiye, kuch badla nahi)

1. **Latent branch-leak risk:** `notifyRoles(branchId)` filter `branchId = X OR branchId IS NULL` use karta hai. Students ka role `branchId = NULL` ke saath save hota hai. Abhi ye function sirf SA/BA ke liye use hota hai, isliye **aaj koi leak nahi hai**. Lekin agar kal koi `roles: ['student']` ke saath branch notification bhejega, to wo saari branches ke students tak pahunchega. Fix: student/trainer ke liye branch home-branch/batch se resolve ho, aur ek test bhi likhenge.
2. Scheduled announcements ka notification kabhi nahi jaata (upar dekho).
3. `notifications` table par `institute_id` / `branch_id` nahi hai. Isolation abhi `user_id` se hai, jo sahi hai, lekin delivery logs aur admin reports ke liye ye columns chahiye.
4. Branch Admin account abhi dev DB mein nahi hai (password policy: min 10 characters). Aapse naya password chahiye.

---

## 3. Phase 10 architecture plan

### 3.1 Notifications
- **Templates (code mein, English):** `fee.due_soon`, `fee.overdue`, `payment.success`, `receipt.ready`, `announcement.new`, `course.new`, `material.new`, `assignment.new`, `test.upcoming`, `result.published`, `attendance.marked`, `batch.timetable_changed`, `holiday.new`, `trainer.batch_assigned`, `class.upcoming`, `submission.received`, `admission.new`, `fee.pending_alert`, `security.alert`... Ek jagah, typed variables ke saath. DB templates nahi: English-only fixed text zyada safe hai, aur admin galti se kisi dusri bhasha ka text nahi daal payega.
- **Delivery (sirf PostgreSQL, D2):** `NotificationDispatcher`. Har trigger ka ek `notification_events` record banega (template, audience, branch, recipient count, skipped-by-preference count, status). Isse delivery log aur failures dikhenge. Insert fail ho to transaction rollback hota hai, aur scheduler jobs ke failure `scheduled_job_runs` mein jaate hain. **Koi FCM/Firebase nahi, koi push token nahi.**
- **Mobile/admin refresh:** app foreground mein aaye, ya har 60 second par, `unread-count` poll hoga (existing endpoint). Halka sa `GET /me/notifications?since=` jodenge.
- **Preferences:** existing table, sirf `in_app` channel. Categories mein `finance`, `system` jodenge.
- **Isolation:** recipients hamesha server par resolve honge (role + branch + batch membership). Naya helper `resolveRecipients({ branchIds, audience, batchIds })` jo students ko enrollment/home branch se aur trainers ko assignment/branch se resolve karega. Har trigger ke liye isolation test.
- **Scheduler:** `@nestjs/schedule` (in-process cron). Jobs:
  - har 5 min: due scheduled announcements → notify
  - roz 9:00 IST: fee due in 3 din / overdue reminders (ek installment par ek din mein max ek)
  - har 15 min: aane wali classes (Lecture `scheduledAt` 60 min mein) → trainer + students
  - Ek DB lock (`pg_try_advisory_lock`) taaki do server instance ek job dobara na chalayein.

### 3.2 Announcements (existing module extend)
- Naye columns: `expiresAt`, `status` (draft/published/archived), `isImportant`, `branchIds[]` (SA multi-branch; naya scope `branches`), audience `trainers` jodna.
- `announcement_reads` (userId, announcementId, readAt). Feed mein `read` flag, aur admin ko read count.
- Expired announcements feed mein nahi dikhte. Archived sirf admin ko dikhte hain.

### 3.3 Analytics
- Existing `/reports/*` extend karenge, naye endpoints kam se kam. Additions: batch-wise distribution, course-wise per branch, trainer strength, activity summary (audit counts by module), filters `courseId`, `batchId`.
- BA ko hamesha sirf assigned branch (existing `branchIds(ctx)` helper).

### 3.4 Reports + export
- Naya `ReportsExportModule`: catalog of reports (student admissions, active/inactive, course-wise, batch-wise, student attendance, fee status, LMS performance, trainer details/batches/attendance/activity, daily/monthly/batch/student attendance, branch summary, daily/monthly collection, pending fees, payment method, refunds, expenses, branch financial summary).
- `GET /reports/catalog`, `GET /reports/run/:key?filters&page` (JSON, paginated), `GET /reports/export/:key?format=csv|xlsx|pdf&filters`.
- Server-side generation, wahi permission + branch scope jo JSON report mein. Export row limit (50,000). Rate limit (10/min/user). Export audit log (`report.exported`).
- **Excel:** `exceljs` library (D3). **PDF:** existing custom PDF generator extend (table, multi-page, landscape). Koi naya PDF dependency nahi.
- Finance reports **Phase 9 ke tables se padhte hain**, finance logic dobara nahi likhenge.

### 3.5 Salary (D0/D4 par depend)
- Phase 9 M9 ka plan hi use hoga: `salary_records` + `salary_adjustments`, monthly generate (staff `monthlySalary` se draft), adjust, approve, mark paid (mode/reference), history, reports, branch-wise + consolidated overview.
- **Data fake nahi:** draft sirf asli staff ke monthly salary se banega.

### 3.6 Audit
- `audit_logs` par `module` column (action prefix se backfill) + gaps bharna (section 1 ki list).
- Login/logout: `activity_logs` already hai. Admin activity page par dono ek saath dikhenge (merged view, read-only).
- Security alerts → SA notification: account locked, refresh token reuse, gateway account change, role/permission change.
- Audit export (CSV) sirf `audit.read` wale ko.

### 3.7 Backup foundation
- `backup-db.ps1` mein log file (`database\backups\backup-history.jsonl`: start, end, size, status, error) + exit code.
- `scripts\register-backup-task.ps1`: **Windows Task Scheduler** mein roz raat 2 baje backup ka task (aapke confirm karne par hi chalega).
- Admin panel: `GET /system/backups` (sirf SA, `system.backups.read`). History file padhta hai: last backup kab hua, size, status, failure. **Restore UI se nahi hoga**, sirf documented manual `restore-db.ps1` (naye DB mein).
- Optional encrypted copy (7-Zip AES) offsite folder mein. Ye docs mein rahega.

---

## 4. Database changes (sirf additive migration)
| Change | Kyun |
|---|---|
| `notifications`: + `institute_id`, `branch_id?`, `template_key?`, `priority` | Isolation, reports, templates |
| New `notification_events` (templateKey, branchId?, audience, recipients, skippedByPreference, status, error) | Delivery logs (Postgres only) |
| `NotificationCategory` + `finance`, `system`; `NotificationType` + naye types | Naye triggers |
| `announcements`: + `status`, `expires_at`, `is_important`, `branch_ids uuid[]`; `AnnouncementScope` + `branches`; `AnnouncementAudience` + `trainers` | Announcements requirement |
| New `announcement_reads` | Read status |
| New `scheduled_job_runs` (job, startedAt, finishedAt, status, processed, error) | Scheduler monitoring |
| `audit_logs`: + `module` | Filter/report |
| Salary (agar Phase 10 mein): `salary_records` + columns, new `salary_adjustments`, `SalaryStatus` + `approved`, `cancelled` | Salary |

Migration se pehle backup, `--create-only`, SQL review, phir dev + test DB par apply. **Koi reset/drop nahi.**

## 5. Backend APIs (naye)
| Method | Path | Kaun |
|---|---|---|
| GET | `/notifications/events?template&status&from&to` | SA (sab branches), BA (apni branch), `notifications.logs.read` |
| POST | `/me/announcements/:id/read` | Student, trainer |
| GET | `/announcements/:id/reads` | Creator / SA / BA (scope) |
| GET | `/reports/catalog`, `/reports/run/:key`, `/reports/export/:key` | Permission per report |
| GET/POST/PATCH | `/finance/salaries...` (Phase 9 M9 plan) | `salary.read/manage` |
| GET | `/system/backups` | SA |
| GET | `/system/jobs` | SA |
| Existing extend | `/announcements`, `/reports/overview|trends|branches|academic`, `/audit-logs` (`module` filter, export) | as now |

## 6. Mobile app changes (Student + Trainer, English only)
- **Firebase nahi (D2).** Foreground / 60s polling se unread badge. Notification tap karne par sahi screen khulegi (`data.route`).
- Notification centre (pehle se hai) + filters (category), announcement detail + read mark, "Important" badge, settings mein in-app preferences.
- **APK size:** koi naya heavy package nahi. 30MB limit ke andar rahega (abhi 20.3MB).
- Trainer: upcoming class, batch assigned, submission received notifications.

## 7. Admin panel changes
- Notifications: notification events log page (SA/BA).
- Announcements: status, expiry, important, multi-branch select (SA), trainers audience, read count.
- Dashboard (SA/BA): batch-wise, course-wise, trainer strength, activity summary, filters.
- **Reports centre:** catalog → filters (date range, branch (SA), course, batch, search) → preview table (paginated) → export CSV / Excel / PDF.
- Salary pages (D0/D4).
- Admin activity: module filter, login events, CSV export.
- Settings → System: backups history, scheduled jobs status (SA only).

## 8. Implementation order (har step ke baad tests + aapko update)
1. Notification foundation: migration, recipient resolver (+ leak fix), templates, delivery log
2. Scheduler + scheduled announcements + fee reminders + class reminders
3. Mobile (Student + Trainer): polling badge, deep links, announcement reads, preferences
5. Announcements upgrade (status, expiry, multi-branch, trainers, reads)
6. Analytics additions
7. Reports centre + CSV/XLSX/PDF export
8. Salary (agar D0 mein Phase 10 chuna)
9. Audit gaps + module + security alerts + activity view
10. Backup history, Task Scheduler script, admin backup page
11. Docs (Notifications, Announcements, Analytics API, Reports, Salary, Audit, Backup & Recovery, Environment, Testing)

**Tests:** 3 test branches (fixtures mein `branchC` jodenge, sirf test DB par). Notification create/deliver, role-based, branch isolation (har trigger), announcement visibility/expiry/scheduled, analytics numbers seed data se match, report permissions + branch scope + export formats, salary access, audit entries + no secrets, backup script (test DB par), tenant isolation. 

**Phase 10 mein nahi banega:** white-label app, APK/AAB generation, signing, Play Console, package IDs, Razorpay ya Phase 9 payment architecture mein koi change.

---

## 9. Aapke decisions chahiye
| # | Sawaal | Mera suggestion |
|---|---|---|
| **D0** | Phase 9 ke baaki modules (M2–M11) ka kya karein? | **Pehle Phase 9 poora karo**, phir Phase 10. Doosra option: Phase 9 pause karke Phase 10 karo, aur salary (M9) + finance dashboards (M10) Phase 10 mein le aao |
| **D1** | Scheduler: backend ke andar `@nestjs/schedule` (naya dependency) | Haan |
| **D2** | ~~FCM~~ | ✅ Decided: Firebase nahi, sirf PostgreSQL in-app |
| **D3** | Excel export ke liye `exceljs` dependency | Haan. PDF existing generator se |
| **D4** | Salary: Phase 9 mein tay hua tha "sirf SA + accountant". Phase 10 kehta hai "BA apni branch ka manage kare (permission ke saath)". Kya BA ko `salary.manage` dein? | BA ko sirf **read** apni branch ka; manage SA + accountant |
| **D5** | Daily backup ke liye Windows Task Scheduler task register karein (raat 2 baje)? | Haan, aapke confirm karne par |
| **D6** | Branch Admin (Rohit) | ✅ Done |
