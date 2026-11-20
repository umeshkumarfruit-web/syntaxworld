# 03 · Folder Structure

```
syntaxworld/
├── apps/
│   ├── mobile/          Flutter app (Student + Trainer)
│   ├── admin-web/       Next.js admin panel (Super Admin + Branch Admin)
│   └── backend/         NestJS API
├── packages/
│   └── shared-types/    OpenAPI se generated TypeScript types
├── database/
│   ├── prisma/          schema.prisma (60 tables)
│   ├── sql/             triggers, CHECKs, partial indexes
│   └── seeds/           dev seed data
├── infrastructure/      future deployment config
├── scripts/             PowerShell helpers (backup, phone USB, env check)
├── docs/                yeh saare documents
├── .gitignore  .gitattributes  .editorconfig  .vscode/extensions.json
└── README.md
```

| Folder | Kyun |
|---|---|
| `apps/` | Teeno chalne wale programs. Har ek apne aap mein alag project hai |
| `packages/` | Aisa code jo ek se zyada app share karte hain |
| `database/` | Schema aur SQL ek jagah, taaki backend se alag padha aur review kiya ja sake |
| `infrastructure/` | Deployment, sirf jab production aayega |
| `scripts/` | Baar-baar chalne wali commands, ek click mein |
| `docs/` | Har bade faisle ka record |

## Flutter — `apps/mobile/lib/` (feature-first)
```
main_dev.dart · main_prod.dart        alag API base URL
app/        router.dart (GoRouter + role redirect), theme/ (tokens, ThemeData light/dark)
core/       api/ (Dio, auth interceptor, refresh lock), storage/ (secure storage),
            errors/ (ApiError mapping), utils/ (money string → paise int, double kabhi nahi)
shared/     widgets/ AppButton, HeroCard, StatusChip, MoneyText, EmptyState, Skeleton
features/
  auth/                 login, session
  student_home/  student_fees/  courses/  materials/  tests/  student_attendance/
  trainer_home/  trainer_attendance/  batches/  assignments/
  notifications/  profile/
  har feature → data/ (repository, DTOs) · domain/ (models) · presentation/ (screens, widgets, providers)
```

## NestJS — `apps/backend/src/`
```
main.ts · app.module.ts
config/      env validation (secret missing ho toh app start hi nahi hogi)
prisma/      PrismaService (driver adapter @prisma/adapter-pg)
common/      guards (jwt, permission, branch-scope), decorators (@CurrentUser, @RequirePermission),
             filters (error format), interceptors (audit, request-id), pipes, pagination helpers
modules/     auth, users, roles, devices, institutes, branches, staff, students, courses, batches,
             enrollments, fees, payments, refunds, cash-closings, expenses, salary, attendance,
             leave, holidays, files, materials, lectures, assessments, assignments,
             announcements, notifications, reports, audit
  har module → *.controller.ts · *.service.ts · dto/ · *.spec.ts
```

## Next.js — `apps/admin-web/src/`
```
app/(auth)/login
app/(dashboard)/  dashboard, admissions, students, courses, batches, staff, fees, payments,
                  expenses, attendance, reports, notifications, settings,
                  (sirf SA) branches, roles, audit
components/ui/     Button, Input, Table, StatusChip, StatCard, Modal, Drawer, Tabs, Toast
components/layout/ Sidebar, Topbar, BranchSwitcher (sirf SA)
features/<module>/ api hooks, forms, tables
lib/               api client (generated), auth, money/date formatting
styles/            Tailwind tokens = SyntaxWorld design system
```
