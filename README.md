# SyntaxWorld — Coaching ERP + LMS

Multi-branch coaching institute ke liye ERP + Learning Management System. Ek centralized backend, Student/Trainer ke liye Android app, aur Super Admin/Branch Admin ke liye web panel. Aage chalkar ise kai institutes ko SaaS ke roop mein dene ki taiyari bhi hai.

| Part | Tech | Folder |
|---|---|---|
| Android app (Student + Trainer) | Flutter · Riverpod · GoRouter · Dio | `apps/mobile` |
| Admin panel | Next.js · TypeScript · Tailwind | `apps/admin-web` |
| API | NestJS · REST `/api/v1` · JWT + RBAC | `apps/backend` |
| Database | PostgreSQL 18 · Prisma 7.10.1 | `apps/backend/prisma/` (schema + migrations), `database/` (SQL, backups) |

## Status
- ✅ Phase 1: development environment (Flutter, Android SDK, Chrome, VS Code, Git). Physical phone test abhi baaki hai.
- ✅ Phase 2: architecture, schema, API design, UI design system, monorepo, docs
- ✅ Phase 3: backend foundation (auth, RBAC, tenant + branch isolation, institute/branches/staff/users/files, audit, backup). Report: [docs/phase-3-completion-report.md](docs/phase-3-completion-report.md)
- ✅ Phase 4: students/admission, courses, batches, fees, Super Admin web panel
- ✅ Phase 5: Branch Admin panel (admission, attendance, staff attendance, holidays, announcements, expenses, accountant role). Doc: [docs/phase-5/05-branch-admin-panel.md](docs/phase-5/05-branch-admin-panel.md)
- ✅ Phase 6: Student Android app (Flutter) + student request APIs + web Student requests page. Doc: [docs/phase-6/PHASE_6_STUDENT_APP.md](docs/phase-6/PHASE_6_STUDENT_APP.md)
- ✅ Phase 7: Trainer mode in the same app (Student/Trainer login), trainer dashboard, batches, students, attendance, check-in, profile. Doc: [docs/phase-7/PHASE_7_COMPLETION_REPORT.md](docs/phase-7/PHASE_7_COMPLETION_REPORT.md)

## Documents
| # | Doc |
|---|---|
| 01 | [System Architecture](docs/01-system-architecture.md) |
| 02 | [Technology Stack](docs/02-technology-stack.md) |
| 03 | [Folder Structure](docs/03-folder-structure.md) |
| 04 | [ER Diagram](docs/04-er-diagram.md) |
| 05 | [PostgreSQL Schema](docs/05-database-schema.md) · [`schema.prisma`](apps/backend/prisma/schema.prisma) |
| 06 | [Role & Permission Matrix](docs/06-role-permission-matrix.md) |
| 07 | [API Architecture](docs/07-api-architecture.md) |
| 08 | [Authentication Flow](docs/08-auth-flow.md) |
| 09 | [Multi-Branch Data Access](docs/09-multi-branch-access.md) |
| 10 | [UI/UX Module Map](docs/10-ui-ux-module-map.md) |
| 11 | [Local Development Setup](docs/11-local-dev-setup.md) |
| 12 | [Security Checklist](docs/12-security-checklist.md) |
| 13 | [Phase 3 Roadmap](docs/13-phase3-roadmap.md) |

Offline HTML copies of the visual designs: `docs/artifacts/`.

## Phase 3 docs (jaisa bana hai)
| # | Doc |
|---|---|
| P3-01 | [Backend Setup](docs/phase-3/01-backend-setup.md) |
| P3-02 | [PostgreSQL Setup](docs/phase-3/02-postgresql-setup.md) |
| P3-03 | [Prisma & Migrations](docs/phase-3/03-prisma-migrations.md) |
| P3-04 | [Environment Variables](docs/phase-3/04-environment-variables.md) |
| P3-05 | [Authentication Flow](docs/phase-3/05-auth-flow.md) |
| P3-06 | [RBAC](docs/phase-3/06-rbac.md) |
| P3-07 | [Tenant & Branch Isolation](docs/phase-3/07-tenant-isolation.md) |
| P3-08 | [API Endpoints](docs/phase-3/08-api-endpoints.md) |
| P3-09 | [Testing](docs/phase-3/09-testing.md) |
| P3-10 | [Backup & Restore](docs/phase-3/10-backup-restore.md) |
| ✔ | [Phase 3 Completion Report](docs/phase-3-completion-report.md) |

## Quick start (backend)
```powershell
cd appsackend
npm run start:dev      # http://127.0.0.1:4000/api/v1/docs
```

## Golden rules
1. Paisa hamesha `NUMERIC(12,2)`, aur payments kabhi edit ya delete nahi hongi
2. Har sensitive kaam ki authorization server par hogi. Frontend ke bheje `branchId` par bharosa nahi
3. Secrets sirf `.env` mein, jo kabhi commit nahi hogi
4. Database sirf `localhost` par, phone sirf API se baat karega
