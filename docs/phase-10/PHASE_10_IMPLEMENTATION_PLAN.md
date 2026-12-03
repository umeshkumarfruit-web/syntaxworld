# Phase 10: Notifications, announcements, analytics, reports, salary, audit, backup

> **Version 2 – inspection report + plan (2026-11-24). Status: APPROVED (2026-11-24, saare suggestions D0/D2/D7/D8/D9 maane gaye).**
> Progress: **Step 1 ho gaya** (notification foundation: templates, `send()`, delivery log `notification_events`, branch-safe recipient resolver, `GET /notifications/events`). **Step 2 ho gaya** (scheduler: `@nestjs/schedule@12.0.3`, `scheduled_job_runs`, advisory lock, scheduled announcements, fee + class/test reminders, `GET /system/jobs`). Agla: Step 3 mobile.
>
> ⚠️ **Step 2 mein mila purana bug (decision chahiye, D10):** Prisma adapter-pg timestamps ko UTC wall-clock ki tarah bhejta hai aur DB session timezone `Asia/Calcutta` hai, isliye DB mein har Prisma-written `timestamptz` asli instant se 5:30 ghante peeche store hota hai. App ke andar read/write dono same galti karte hain, isliye app sahi dikhata hai; lekin psql/BI reports, DB `now()` comparisons, aur kisi UTC server par restore galat time denge. Fix = connection timezone UTC + ek baar ka data correction migration (+5:30), alag step mein, aapki approval ke baad.
> Version 1 (2026-11-23) git history mein hai. Is version mein actual code dobara check kiya gaya; v1 ki kuch baatein ab sahi nahi thi (section 2.9 dekho).
>
> Pehle ke decisions (v1, user ne diye) jo abhi bhi lagu hain, jab tak aap badlein nahi:
> **D1** `@nestjs/schedule` haan · **D2** Firebase/FCM nahi (sirf PostgreSQL in-app) · **D3** `exceljs` haan · **D4** salary manage = SA + accountant, BA sirf apni branch ka read · **D5** roz 02:00 backup task (register ho chuka, chal raha hai).

---

## 1. Phase 1–9 ki asli sthiti (code + git se check kiya)

| Phase | Kya hai | Status |
|---|---|---|
| 1–3 | Architecture, DB schema, auth (JWT + refresh rotation), roles/permissions, multi-branch scope, backup scripts | ✅ |
| 4 | Fees, EMI, discounts, payments, refunds, cash closing, Super Admin panel | ✅ |
| 5 | Branch Admin panel | ✅ |
| 6 | Student app | ✅ |
| 7 | Trainer app | ✅ |
| 8 | LMS (lessons, materials, question bank, tests/quizzes, assignments, progress, certificates) | ✅ |
| 9 | M1 gateway accounts ✅ · M2 online payments ✅ · M3 student Pay Fees ✅ · M3b online admission ✅ | Partial |
| 9 | M4 branch fee structures/late fee · M5 coupons · M6 gateway refunds/corrections · M7 receipt upgrades · M8 expense approval · M9 salary · M10 finance dashboards · M11 docs | ❌ Baaki |
| Extra (24 Nov, commit nahi hua) | Ek account ek mobile (single-device login), Lectures (class + recording), trainer content auto-publish | Bana + tested, **uncommitted** |

**Test baseline (aaj chalaye):** backend e2e 174/174, unit 35/35; mobile 59/59, `flutter analyze` clean. **Admin web mein koi automated test nahi hai** (na Jest, na Playwright).

---

## 2. Har area: kya hai, kya nahi

### 2.1 Notifications
| Feature | Status |
|---|---|
| `notifications` table, list / unread count / mark read / read all (`/me/notifications...`) | ✅ |
| Preferences (`notification_preferences`, channel × category), `notifyUsers` opt-out respect karta hai | ✅ (sirf `in_app` use hota hai) |
| Mobile notification centre (Student + Trainer), admin `/notifications` page + badge | ✅ |
| Triggers mile (code mein): payment received, discount/refund approval pending (SA), online payment needs review (SA/BA), admission request new/approved/rejected, attendance correction request/approved/rejected, new assignment, assignment graded, test result, certificate, material/lesson published, announcement publish, **lecture scheduled, recording available** | ✅ |
| Fee due / overdue reminders, upcoming test/class reminders, scheduled announcement notification | ❌ (koi scheduler nahi) |
| Trainer: batch assigned, submission received, timetable change | ❌ |
| BA/SA: new student registration, pending fee alert, security events (account locked, token reuse), branch performance | ❌ |
| Templates (ek jagah), delivery log, failure log | ❌ (title/body har service mein alag likha hai) |
| `notifications` par `institute_id` / `branch_id` / template key | ❌ |
| Mobile unread badge auto-refresh | ❌ Sirf screen refresh par. Koi polling nahi |
| `push_tokens` table | Hai, lekin koi API/sender nahi. D2 ke hisaab se use nahi hoga |

### 2.2 Announcements
| Feature | Status |
|---|---|
| Scope institute / branch / batch; audience all / students / staff; `publishAt` (schedule) | ✅ |
| BA sirf apni branch; SA poora institute; feed `GET /me/announcements` | ✅ |
| Publish par notification | ⚠️ Sirf turant publish par. Scheduled ka time aane par nahi jaata |
| Expiry, status (draft/published/archived), important flag, read status, read count | ❌ |
| SA ka kai chuni hui branches ko bhejna; audience "sirf trainers" | ❌ |

### 2.3 Analytics (`/reports/*`)
| Endpoint | Status |
|---|---|
| `overview`, `trends` (monthly), `branches` (branch-wise), `finance`, `academic`; BA hamesha apni branch (`branchIds(ctx)`) | ✅ Real data |
| `/lms/reports/*` (Phase 8) | ✅ |
| Batch-wise distribution, trainer strength per branch, activity summary, course/batch filters, online vs offline collection split | ⚠️ / ❌ |

### 2.4 Reports + export
- Admin mein CSV export **sirf current page ka, browser side** (attendance, expenses, finance, learning, reports, staff attendance, admissions).
- Server-side report catalog, full export, Excel (.xlsx), PDF report: ❌. Receipt ke liye ek chhota custom PDF generator hai (sirf text).

### 2.5 Salary
- `salary_records` table (gross, deductions, net, status `draft|paid`), `StaffProfile.monthlySalary`, permissions `salary.read/manage`. Staff screen par salary sirf SA dekh/badal sakta hai.
- **Salary records ka koi API ya UI nahi** (Phase 9 M9 baaki).

### 2.6 Audit & activity
- `audit_logs` append-only (DB trigger), secrets scrub, ~85 action types. `activity_logs` (login, failed login, logout, token reuse). `GET /audit-logs` + admin "Activity" page.
- Check kiya: student, staff, batch, course, branch, fee plan ke **update** functions sab audit likhte hain; enrollment status aur refund approve/reject/paid template string se log hote hain. ✅
- Kami: `module` column/filter nahi, login events admin page par audit ke saath nahi dikhte, `report.exported` aur `salary.*` actions nahi (kyunki features nahi), security alerts SA ko nahi jaate, audit CSV export nahi.

### 2.7 Backup
- `scripts/backup-db.ps1` (pg_dump, verify, keep 14), `restore-db.ps1` (hamesha naye DB mein), docs `docs/phase-3/10-backup-restore.md` ✅
- Windows task **`SyntaxWorld-DB-Backup`** registered, aaj 10:34 chala, result 0, agla 25 Nov 02:00 ✅. `database/backups/backup-task.log` (plain text) bhi ban raha hai.
- Machine-readable history, admin mein backup status, failure alert, encrypted offsite copy: ❌

### 2.8 Security / isolation
- Har route server-side permission + branch scope ✅. Tenant (institute) isolation ✅. Throttle 21 controllers par ✅.
- ⚠️ **Latent leak risk (v1 wala, abhi bhi hai):** `notifyRoles(branchId)` filter `branchId = X OR branchId IS NULL` hai, aur students ke role `branchId = NULL` ke saath save hote hain. **Aaj koi leak nahi**, kyunki saare 6 callers sirf `super_admin` / `branch_admin` ko bhejte hain. Lekin koi bhi aage `roles: ['student']` ke saath branch notification bheje to wo saari branches ke students tak jaayega. Phase 10 ke pehle step mein fix + test.

### 2.9 v1 plan mein jo galat / purana tha
- v1 ne kaha tha audit mein student/staff/batch/course/branch update, enrollment change, refund approve/reject/paid, fee plan update ke gaps hain. **Code check karne par ye sab log ho rahe hain.** Ye kaam plan se hata diya.
- v1 ke time M2/M3 baaki the. Ab ho gaye, isliye online payments ka data finance reports mein aa sakta hai.
- Lectures ab hain, isliye "upcoming class reminder" ab possible hai.

---

## 3. Phase 10 plan (sirf jo nahi hai wahi banega)

### 3.1 Notification foundation
- **Recipient resolver** (`resolveRecipients`): students ko enrollment/home branch se, trainers ko active assignment se, BA ko role branch se resolve karega. `notifyRoles` ka leak risk isi se fix hoga. Har trigger ke liye isolation test.
- **Templates in code** (English, typed variables): `fee.due_soon`, `fee.overdue`, `payment.success`, `announcement.new`, `material.new`, `assignment.new`, `test.upcoming`, `result.published`, `attendance.marked`, `batch.timetable_changed`, `holiday.new`, `trainer.batch_assigned`, `class.upcoming`, `submission.received`, `admission.new`, `student.registered`, `fee.pending_alert`, `security.alert`. Maujooda triggers dheere-dheere templates par shift honge, text same rahega.
- **Delivery log:** naya `notification_events` table (template, branch, audience, recipients, skipped by preference, status, error).
- **D2 (Firebase nahi):** push nahi. Mobile mein foreground + har 60 sec unread poll. Channel ka design aisa rakhenge ki baad mein FCM jodna ho to sirf ek naya sender likhna pade, baaki code na badle.

### 3.2 Scheduler (`@nestjs/schedule`, D1)
- Har 5 min: due scheduled announcements → notify.
- Roz 09:00 IST: fee installment 3 din mein due / overdue → student (ek installment par din mein max ek); BA ko daily pending fee summary.
- Har 15 min: 60 min mein shuru hone wali lecture/test → trainer + students.
- `pg_try_advisory_lock` taaki ek job do baar na chale; har run `scheduled_job_runs` mein.

### 3.3 Announcements upgrade
- `status`, `expires_at`, `is_important`, `branch_ids[]` (SA multi-branch), audience `trainers`, `announcement_reads` + read count. Expired feed mein nahi, archived sirf admin ko.

### 3.4 Analytics additions
- Existing `/reports/*` hi extend: batch-wise distribution, course-wise per branch, trainer strength, activity summary (audit counts by module), online vs offline collection, `courseId` / `batchId` filters. Koi fake/hardcoded number nahi.

### 3.5 Reports centre + export
- `GET /reports/catalog`, `GET /reports/run/:key` (JSON, paginated), `GET /reports/export/:key?format=csv|xlsx|pdf`.
- Reports: student admissions, active/inactive, course-wise, batch-wise, student attendance, fee status, LMS performance; trainer details / batches / courses / attendance / activity; daily / monthly / batch / student attendance, branch summary; daily / monthly collection, pending fees, payment method, refunds, expenses, branch financial summary.
- Wahi permission + branch scope jo JSON mein. Max 50,000 rows, rate limit 10/min/user, har export audit (`report.exported`). Excel = `exceljs` (D3); PDF = existing generator extend (table, multi-page). Finance reports Phase 9 tables se padhenge, finance logic dobara nahi.

### 3.6 Salary (= Phase 9 M9, D4)
- Monthly generate (asli staff ke `monthlySalary` se draft), adjustments (allowance/deduction, reason), approve, mark paid (mode, reference, date), cancel, history, branch-wise + consolidated overview, salary reports.
- SA + accountant manage; BA sirf apni branch read (D4). Salary amounts sirf `salary.read` walon ko, staff ko sirf apni payslip (optional, aap batao).
- **Fake data nahi.**

### 3.7 Audit
- `audit_logs.module` column (action prefix se backfill), module filter, login events + audit merged read-only view, audit CSV export (sirf `audit.read`), security alerts → SA notification (account locked, token reuse, gateway account change, role change).

### 3.8 Backup foundation
- `backup-db.ps1` mein `backup-history.jsonl` (start, end, size, status, error) + exit code.
- `GET /system/backups` (sirf SA): last backup, size, status, failures. Failure par SA notification. **Restore UI se nahi**, sirf documented manual `restore-db.ps1` (naye DB mein).
- Optional: encrypted offsite copy (docs mein steps).

---

## 4. Database changes (sirf additive migration, koi reset/drop nahi)
| Change | Kyun |
|---|---|
| `notifications` + `institute_id`, `branch_id?`, `template_key?` | Isolation, logs |
| New `notification_events` | Delivery log |
| `NotificationCategory` + `finance`, `system`; `NotificationType` + naye types | Naye triggers |
| `announcements` + `status`, `expires_at`, `is_important`, `branch_ids uuid[]`; scope `branches`; audience `trainers` | Announcements |
| New `announcement_reads` | Read status |
| New `scheduled_job_runs` | Scheduler monitoring |
| `audit_logs` + `module` | Filter, reports |
| `salary_records` + `allowances`, `payment_mode`, `reference`, `paid_by`, `notes`; new `salary_adjustments`; `SalaryStatus` + `approved`, `cancelled` | Salary |

Migration se pehle backup, `--create-only`, SQL review, phir dev + test DB par apply.

## 5. Naye / badle APIs
| Method | Path | Kaun |
|---|---|---|
| GET | `/notifications/events` | SA (sab), BA (apni branch) |
| POST | `/me/announcements/:id/read` | Student, trainer |
| GET | `/announcements/:id/reads` | SA / BA (scope) |
| GET | `/reports/catalog`, `/reports/run/:key`, `/reports/export/:key` | Har report ki apni permission |
| GET/POST/PATCH | `/salaries`, `/salaries/generate`, `/salaries/:id/adjustments`, `/salaries/:id/approve`, `/salaries/:id/pay`, `/salaries/summary` | `salary.read` / `salary.manage` |
| GET | `/system/backups`, `/system/jobs` | SA |
| Extend | `/announcements`, `/reports/overview|trends|branches|academic|finance`, `/audit-logs` (module, export) | Jaise abhi |

## 6. Mobile (Student + Trainer, English only, APK 30 MB ke andar, koi heavy package nahi)
- Unread badge: foreground + 60 sec poll; notification tap → sahi screen (`data.route`).
- Notification centre mein category filter; announcement detail + read mark + "Important" badge; settings mein in-app preferences.
- Trainer: batch assigned, submission received, upcoming class notifications.

## 7. Admin panel
- Notification delivery log page; announcements form mein status, expiry, important, multi-branch (SA), trainers audience, read count.
- Dashboard (SA/BA): batch-wise, course-wise, trainer strength, activity, filters.
- **Reports centre:** catalog → filters (date, branch (SA), course, batch, search) → preview (paginated) → CSV / Excel / PDF.
- Salary pages (list, generate, adjust, approve, pay, history, overview).
- Activity page: module filter, login events, CSV export.
- Settings → System: backup history, scheduled jobs (SA).

## 8. Order (har step ke baad tests + aapko update)
1. Notification foundation (migration, resolver + leak fix, templates, delivery log)
2. Scheduler + scheduled announcements + fee reminders + class/test reminders
3. Mobile: polling badge, deep links, preferences
4. Announcements upgrade
5. Analytics additions
6. Reports centre + CSV/XLSX/PDF
7. Salary
8. Audit module + security alerts + activity view + export
9. Backup history + admin backup page
10. Docs + final report

## 9. Testing
- Backend e2e: 3 branches (fixtures mein `branchC`, **sirf `*_test` DB par**). Notification create/deliver, role-based, branch isolation (har trigger), announcement visibility/expiry/schedule, analytics numbers seed se match, report permissions + branch scope + har format, salary access, audit entries + secrets na hon, scheduler jobs (time freeze), tenant isolation.
- Backup script test DB par.
- Mobile widget/unit tests. Admin web: abhi koi test framework nahi hai. Kya Phase 10 mein Playwright/Vitest jodna hai? (D9)

## 10. Docs
Notifications, Announcements, Analytics API, Reports, Salary, Audit, Backup & Recovery, Environment, Testing. PowerShell commands ke saath, Hinglish explanation, UI English.

## 11. Phase 10 mein nahi
White-label app, APK/AAB generation, signing, Play Console, package IDs, Razorpay/Phase 9 payment architecture change, Phase 9 finance modules dobara banana.

---

## 12. Aapke decisions chahiye
| # | Sawaal | Mera suggestion |
|---|---|---|
| **D0** | Phase 9 ke baaki modules (M4 fee structures/late fee, M5 coupons, M6 gateway refunds, M7 receipts, M8 expense approval, M10 dashboards) ka kya? Salary (M9) is plan mein shaamil hai. | **Phase 10 abhi karo**, M9 salary isi mein. M4–M8 baad mein Phase 9 ke roop mein. Finance reports wahi data dikhayenge jo abhi hai |
| **D2** | Prompt mein FCM "subject to configuration" likha hai, aur aapne pehle "Firebase nahi" kaha tha | Firebase nahi, polling. Code baad mein FCM jodne layak rahega |
| **D7** | Uncommitted kaam (ek id ek mobile, lectures, auto-publish, IP change) ko Phase 10 shuru karne se pehle commit karein? | Haan, alag commits mein |
| **D8** | Staff (trainer) ko app mein apni salary slip dikhe? | Abhi nahi, sirf admin side |
| **D9** | Admin web ke liye test framework (Playwright) jodein? | Haan, kam se kam login + reports + salary permissions ke liye |
