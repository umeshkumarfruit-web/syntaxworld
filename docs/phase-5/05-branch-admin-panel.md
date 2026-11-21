# Phase 5 – Branch Admin Panel

Branch Admin aur Accountant ka web panel + uske backend APIs.
Sab permissions **backend par** check hoti hain; menu chhupana sirf suvidha hai.

> **Badlaav (user ki request):** Receptionist role hata diya gaya hai. Admission, fee collect aur
> student ka saara kaam Branch Admin karta hai, jaise pehle tha. Fee management (plan, EMI,
> collect, receipt, refund) Phase 4 jaisa hi hai. Purani DB rows delete nahi hui:
> - `receptionist` enum value DB mein abhi bhi hai.
> - Sync (`npx prisma db seed` / app tests) us role ki saari permissions hata deta hai.
> - Role list aur role assign mein wo nahi dikhta.
> - Naya receptionist account nahi ban sakta (400).

## 1. Kaun kya kar sakta hai

| Kaam | Super Admin | Branch Admin | Accountant | Trainer |
|---|---|---|---|---|
| Dashboard | ✅ sab branches | ✅ apni branch | ✅ | – |
| Offline admission (`POST /admissions`) | ✅ | ✅ | ❌ | ❌ |
| Fee collect (cash/UPI) | ✅ | ✅ | ✅ | ❌ |
| Student edit / documents / activate | ✅ | ✅ | ❌ | ❌ |
| Course banana/edit | ✅ | ❌ (403) | ❌ | ❌ |
| Batch banana/edit/status | ✅ | ✅ apni branch | ❌ | ❌ |
| Trainer assign | ✅ | ✅ (trainer usi branch ka) | ❌ | ❌ |
| Student attendance lagana | ✅ | ✅ (koi bhi pichhla din) | ❌ | ✅ sirf aaj, apna batch |
| Attendance correction | ✅ | ✅ (reason zaroori) | ❌ | ❌ |
| Staff attendance dekhna / manual entry | ✅ | ✅ (apni nahi) | ❌ | ❌ |
| Holiday | ✅ institute-wide + branch | ✅ apni branch | ❌ | ❌ |
| Announcement | ✅ institute/branch/batch | ✅ branch/batch | ❌ | ✅ apna batch |
| Expenses | ✅ + void | ✅ add/edit (void nahi) | ✅ add | ❌ |
| Branch Admin banana | ✅ | ❌ (403) | ❌ | ❌ |
| Trainer/Accountant banana | ✅ | ✅ apni branch | ❌ | ❌ |
| Salary / payroll | Phase 9 | – | ❌ | ❌ |

Branch hamesha **logged-in user ke role assignment** se aati hai. Client ka bheja `branchId` sirf
check hota hai: scope ke bahar ho toh 403, doosre institute ka record ho toh 404.

## 2. Naye APIs (`/api/v1`)

| Method | Path | Permission | Note |
|---|---|---|---|
| POST | `/admissions` | students.create + enrollments.create | Ek transaction mein student, Student ID, enrollment, fee plan, discount, pehli payment aur receipt. Payment ho toh `Idempotency-Key` zaroori. Same key dobara bhejne par 200 + `Idempotent-Replayed: true` |
| POST | `/attendance/sessions` | attendance.mark | `{batchId, date?, records[]}` · holiday par 422 `HOLIDAY` · duplicate par 409 `SESSION_EXISTS` |
| GET | `/attendance/sessions`, `/attendance/sessions/:id` | attendance.read | |
| PUT | `/attendance/sessions/:id/records/:studentId` | attendance.correct | `{status, reason}`: purani value, nayi value, kisne, kab aur reason save hote hain |
| GET | `/attendance/daily`, `/attendance/report`, `/attendance/students/:id` | attendance.read | |
| POST | `/attendance/me/check-in`, `/attendance/me/check-out` | attendance.self | Geofence verdict: ok / outside_fence / suspicious |
| GET | `/attendance/staff/daily`, `/attendance/staff/monthly`, `/attendance/staff/:id` | attendance.staff.read | Late = shift start + grace (settings) |
| POST | `/attendance/staff/manual` | attendance.correct | Apni attendance edit nahi kar sakte (403) |
| PATCH | `/attendance/staff/records/:id` | attendance.correct | Reason zaroori, audit hota hai |
| GET/POST/PATCH/DELETE | `/holidays` | read: logged-in · write: holidays.manage | |
| GET/POST/PATCH/DELETE | `/announcements` | announcements.create / .delete | `scope`, `audience`, `publishAt` |
| GET | `/me/announcements` | logged-in | User ki apni feed |
| GET/POST/PATCH | `/expenses`, POST `/expenses/:id/void` | expenses.* | Delete nahi hota; sirf SA reason ke saath void karta hai |
| GET | `/staff/:id/assignments` | staff.read | Trainer ke batches + students |
| GET | `/students?from&to&courseId&status` | students.read | Admissions report |

Overview (`/reports/overview`) mein naye fields aaye hain:
- `finance.collectedToday`, `paymentsToday`, `upcomingInstallments7d`
- `attendance.students` / `attendance.staff`
- `employees`

Trends mein `attendancePct` naya field hai.

Migration: `20261122090000_phase5_branch_admin` (sirf naye columns/enum values, koi data nahi hatata).

## 3. Web pages (admin-web)

| Page | Kya hai |
|---|---|
| `/dashboard` | Aaj ka collection, agle 7 din ki EMI, aaj ki student/staff attendance, recent admissions, holidays, announcements, recent activity. Charts: admissions, collection, attendance %, course-wise, batch-wise |
| `/students/new` | Offline admission form → confirm dialog → ek request. Duplicate ka shak ho toh alag confirm. Temporary password sirf ek baar dikhta hai |
| `/students/:id` | Edit, activate/deactivate, batch mein enroll, enrollment history, attendance %, fees, documents upload/download |
| `/courses` | Naya course + edit (sirf SA) |
| `/batches`, `/batches/:id` | Naya batch, edit (timing, din, capacity, dates, status, courses), trainer assign/hatana, student-wise attendance |
| `/staff`, `/staff/:id` | Tabs: Branch Admins, Trainers, Accountants. Trainer profile mein batches, students aur attendance |
| `/attendance` | Daily (batch-wise + absent list + attendance lagana), sessions + correction, report + CSV |
| `/staff-attendance` | Daily (late/absent/flags), manual entry/correction, monthly report + CSV, corrections log |
| `/holidays`, `/announcements`, `/expenses` | CRUD, scheduling, decimal totals, CSV |
| `/reports` → Admissions | Date range, search, pagination, CSV |

## 4. Paisa aur data ke rules (jo follow hue)
- Saari raqam backend par Decimal mein calculate hoti hai. Frontend total nahi jodta.
- Payment delete nahi hota; admission ke andar payment fail ho toh poora admission rollback hota hai (test mein verified).
- Har receipt number unique hai (`RCP-<branch>-<year>-NNNNN`). Kisne aur kab collect kiya, dono save hote hain.
- Card number aur CVV kabhi nahi liye jaate; sirf cash/UPI (UTR) hai.
- Attendance kabhi chupchap overwrite nahi hoti. Har correction ka record `attendance_corrections` aur audit log dono mein jaata hai.
- Expense delete nahi hota, void hota hai, aur record rehta hai.

## 5. PowerShell commands
```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npx prisma migrate deploy          # naya migration (data safe)
npx prisma db seed                 # naye roles/permissions sync (idempotent)
npm run test:e2e                   # 122 tests
npm run start:dev                  # API :4000

cd C:\CoachingERP\syntaxworld
$env:NODE_EXTRA_CA_CERTS='C:\src\java-truststore\avast-root-current.pem'   # Avast HTTPS scanning ho toh
npm run web:build
npm run start -w apps/admin-web    # http://localhost:3001  (127.0.0.1 nahi; CSRF origin check)
```

## 6. Testing report
- `test/phase5-branch-admin.e2e-spec.ts`: 8 scenarios (batches/trainer, admission transaction, student attendance, holidays, staff attendance, announcements, expenses, employees + dashboard).
- Poora suite: **122/122 pass**. Backend `tsc` aur ESLint clean hain. Web `tsc` clean hai aur production build pass hai.
- Manual demo test DB ke naye institute par kiya (asli APIs se). Admission + receipt, trainer attendance, BA correction, check-in, manual entry, holiday, notice aur expense sab chale, aur 13 screenshots liye.

## 7. Known limitations (honest)
- Leave apply/approve ka UI/API abhi nahi bana. Staff report approved leave ko gin leta hai, par leave banane ka flow baad mein aayega.
- Scheduled announcement apne time par feed mein dikh jaata hai, par us waqt notification nahi jaati (scheduler/job runner abhi nahi hai).
- Push, SMS aur email delivery **nahi** hai; sirf in-app notification jaati hai.
- Working days mein sirf Sunday chhut-ta hai. Branch-wise weekly off ka setting nahi hai.
- Students list ke `from/to` filter mein IST (+05:30) fixed hai.
- Staff check-in mobile app se hona hai (API tayyar hai; mobile UI Phase 6+ mein).
- Role ki permissions UI se badalna abhi nahi hai (roles fixed catalog se).
- Course modules/LMS content UI agle phase mein.
- Admin-web mein ESLint config nahi hai (sirf `tsc` + prettier chalte hain).
