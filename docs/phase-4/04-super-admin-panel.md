# Phase 4 — Super Admin Web Panel

Date: 2026-11-21. App: `apps/admin-web` (Next.js 16, BFF proxy), backend `apps/backend` (NestJS).

Iss phase ke rules:
- Har number backend se aata hai. Koi fake data nahi hai; data na ho toh empty state dikhta hai.
- Menu chhupana sirf UI ki suvidha hai. Asli security backend par har API ki permission check se hai.
- Paise ka hisaab sirf backend karta hai; frontend kabhi total nahi jodta.

## 1. Chalane ke commands (PowerShell)
```powershell
cd C:\CoachingERP\syntaxworld
# 1) Backend (terminal 1)
npm run start:dev -w apps/backend
# 2) Admin web (terminal 2) -> http://localhost:3001
npm run web:dev
# Production build check
npm run web:build
# Backend tests (test DB)
cd apps\backend
npm run test:e2e
```
Agar `web:build` mein Google font ka error aaye (Avast HTTPS scanning), toh:
```powershell
$env:NODE_EXTRA_CA_CERTS = "C:\src\java-truststore\avast-root-current.pem"
npm run web:build
```

## 2. Naye backend APIs
| API | Permission | Kaam |
|---|---|---|
| `GET /reports/overview?branchId=` | dashboard.read | Branches, students, trainers, branch admins, courses, batches, aaj ke admissions. `finance` sirf reports.finance wale ko milta hai, warna null. `attendance` = null (module nahi bana). |
| `GET /reports/trends?months=1..24` | dashboard.read | Mahine-wise admissions, enrollments aur collection (Asia/Kolkata). |
| `GET /reports/branches?from&to` | reports.academic | Branch-wise students, enrollments, admissions, trainers, collected, pending. |
| `GET /reports/finance?from&to&branchId` | reports.finance | Collected, refund, net, voided, pending, overdue, aur mode/branch/month/refund/discount/EMI ka breakdown. |
| `GET /reports/academic` | reports.academic | Course-wise batches/enrollments; batch capacity aur fill %. |
| `GET /audit-logs` (page, branchId, actorUserId, action prefix, entityType, entityId, from, to) | audit.read | Sirf apne institute ke logs. Branch Admin ko sirf apni branch ke. Password, token, secret, hash, OTP, card aur CVV keys `[redacted]` aati hain. |
| `GET /me/notifications`, `GET /me/notifications/unread-count`, `POST /me/notifications/:id/read`, `POST /me/notifications/read-all` | login | Sirf apni notifications; doosre ki notification par 404. |
| `GET/PUT /me/notification-preferences` | login | 4 channel × 4 category. Abhi sirf in_app deliver hota hai. |
| `POST /staff/:id/password-reset` | staff.update | Staff ko reset link email/SMS par bhejta hai. Password ya token kabhi response mein nahi aata. Khud ko reset nahi kar sakte; Branch Admin sirf trainer ka kar sakta hai. Audit hota hai. |
| `GET /students?courseId&status=active\|inactive` | students.read | Naye filters. |

Notifications in actions par banti hain:
- Discount approval pending → Super Admin ko.
- Refund request → Super Admin ko. Request karne wale ko khud ki notification nahi jaati.

## 3. Panel ke pages
| Page | Kya hai |
|---|---|
| Dashboard | Asli stat cards; collection aur admissions ke charts (SVG, koi library nahi); branch-wise students/admissions; overdue EMI. Attendance par "module abhi nahi bana" dikhta hai. |
| Branches | Search, active filter, create/edit modal, activate/deactivate (confirm dialog ke saath). Detail page par stats, admins aur trainers, activity. |
| Admins & Trainers | Tabs, filters, account create (temporary password sirf ek baar dikhta hai). Detail page par roles, branch assign/remove, block/activate (reason ke saath), reset link, effective permissions, activity aur account changes. |
| Students | Branch, batch, course, status aur search filters; profile (guardians, enrollment, fee summary). Attendance empty state. |
| Courses / Batches | List aur filters; batch detail par trainers aur students. |
| Financial overview | Date range, totals, charts, mode/EMI tables, CSV export. Refund approval queue (approve, reject, mark paid) aur discount approval queue. |
| Fees & EMI, Payments | Pehle se bane (M5). |
| Admin activity | Audit log, filters ke saath; har row ka before/after redacted JSON. |
| Roles & Permissions | Database se read-only matrix. |
| Notifications | Inbox (read / read-all), settings matrix, topbar bell par unread count. |
| Reports | Branch, batch aur course-wise reports, CSV export. |
| Profile | Account info, password change. |

Topbar mein dark/light toggle, notification bell, profile menu aur logout hain. Sidebar par institute ka naam aur initials dikhte hain; mobile par drawer menu khulta hai.

## 4. Security (kya kiya)
- Saari reports `branchIdsWhere(ctx)` se scoped hain. Branch Admin doosri branch ka `branchId` bheje toh 403 milta hai; doosre institute ki branch par 404 (tested).
- Trainer ko finance nahi dikhta: `finance` null aata hai, aur `/reports/finance` par 403.
- Staff password reset:
  - Branch Admin, Super Admin ko reset nahi kar sakta (403/404).
  - Koi khud ko reset nahi kar sakta (403).
  - Doosre institute ke staff par 404.
  - Trainer ke paas yeh permission nahi hai (403).
- Role assign/remove pehle se backend check karta hai: Branch Admin roles assign nahi kar sakta (403, tested). Super Admin role UI se diya hi nahi jaata.
- CSV export mein Excel formula injection se bachav hai: `=`, `+`, `-` ya `@` se shuru hone wali values ke aage `'` lag jaata hai.
- Koi plain password store ya log nahi hota. Audit metadata mein secrets redact hote hain.

## 5. Tests
- `test/phase4-admin.e2e-spec.ts`: 7 tests.
  - Overview counts aur scope, tenant isolation.
  - Trends, branch summary, finance aur academic reports.
  - Audit log scoping aur redaction.
  - Notifications flow aur preferences.
  - Password reset ke rules, escalation se bachav, students filters.
- Pura suite: **10 suites, 114 tests pass**. `tsc` aur eslint clean. `next build` pass (21 routes).

## 6. Known limitations (sach)
- **Attendance**: module (roadmap M7) nahi bana. Dashboard, student aur batch pages par saaf empty state hai, koi number nahi.
- **Role permissions edit**: system roles sab institutes ke liye common hain, isliye matrix read-only hai. Custom roles agle phase mein.
- **Email/SMS/push delivery**: settings save hoti hain, par delivery sirf in-app hai. Reset link ke liye `MESSAGE_DRIVER` (SMTP/SMS) chahiye, warna 422 `MESSAGING_DISABLED` aata hai.
- **Course/batch create-edit UI**: API pehle se hai (Phase 4 step 2); panel mein abhi sirf view hai.
- **Browser test**: UI ka manual click-through owner ke browser par baaki hai. API e2e tests aur build verified hain.
- **Charts**: simple SVG hain, PDF export nahi; CSV export hai.
