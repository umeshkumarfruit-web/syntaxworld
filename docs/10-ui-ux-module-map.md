# 10 · UI/UX Module Map

Visual preview (Design System + 4 screens): **SyntaxWorld UI Preview**
→ https://claude.ai/artifact/Qo5127Sucewmea1szzVm4o

## Design System v0.2 (premium)
| Token | Value | Use |
|---|---|---|
| Midnight | `#0B1226 → #1E2360` gradient, violet + gold aurora glow | Hero cards, admin sidebar |
| Royal Indigo | `#5B5BF0` (button gradient `#6D5DFC → #4B48E0`) | Buttons, links, progress |
| Champagne Gold | `#E8B65A` (dark par `#F2C97A`) | **Sirf paisa**: balance, due EMI, collection |
| Pearl | `#F6F5FB` | Background |
| Ink / Muted | `#12152B` / `#5B6478` | Text |
| Success / Warning / Danger | `#12805C` / `#B86E00` / `#C2334D` | Status chips (hamesha text label ke saath) |
| Fonts | Sora (headings, numbers) · Inter (body) · JetBrains Mono (IDs, receipt no.) | |
| Shape | Radius 12 / 20 / 22 · soft shadow `0 10px 30px rgba(28,33,86,.06)` · touch target ≥ 44px | |
| Dark mode | Midnight ground, soft indigo `#8B8BFF`, gold | |

## Student app (Flutter)
Bottom nav: **Home · Courses · Tests · Fees · Profile**
- Home: aaj ki class (hero), fees due, attendance %, continue learning, upcoming quiz
- My Courses / Batches → modules → video lectures (progress) · notes/PDF
- Tests & Quiz: list → attempt (timer, auto-save) → result
- Attendance: monthly calendar + %
- Fees: pending balance (hero), EMI timeline, receipts PDF, online pay (baad mein)
- Notifications · Profile (photo, password, devices)

## Trainer app (same Flutter app, trainer role)
Bottom nav: **Home · Batches · Attendance · Content · Profile**
- Home: aaj ki classes, geofence check-in status
- My Batches → students list → student performance
- Attendance: check-in/out (geofence) + batch attendance (P/A/Late, mark all)
- Lectures & content upload (video, PDF, notes) · Tests/quiz create · Assignments grade

## Admin panel (Next.js) — Branch Admin
Sidebar: Dashboard · Admissions · Students · Courses & Batches · Trainers · Fees & EMI · Expenses · Attendance · Reports · Notifications · Settings
- Dashboard: aaj ka collection (hero), due this week, overdue, active students, pending fees table, cash closing, alerts (GPS, leave, batch full)
- Fees & EMI: dues (today/week/overdue), student fee account, collect fee modal (Idempotency-Key), discounts, receipts

## Super Admin (Next.js, extra)
Institute Overview (saari branches combined) · Branch Management · Admin Management · Roles & Permissions · Revenue Analytics (branch-wise) · Profit & Loss · Activity Monitoring / Audit · Global Reports · System Settings · Branch switcher (topbar)
