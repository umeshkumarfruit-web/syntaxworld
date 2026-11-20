# SyntaxWorld — Coaching ERP + LMS

Multi-branch coaching institute ke liye ERP + Learning Management System. Ek centralized backend, Student/Trainer ke liye Android app, aur Super Admin/Branch Admin ke liye web panel. Aage chalkar ise kai institutes ko SaaS ke roop mein dene ki taiyari bhi hai.

| Part | Tech | Folder |
|---|---|---|
| Android app (Student + Trainer) | Flutter · Riverpod · GoRouter · Dio | `apps/mobile` |
| Admin panel | Next.js · TypeScript · Tailwind | `apps/admin-web` |
| API | NestJS · REST `/api/v1` · JWT + RBAC | `apps/backend` |
| Database | PostgreSQL 18 · Prisma 7.10.1 | `database/` |

## Status
- ✅ Phase 1: development environment (Flutter, Android SDK, Chrome, VS Code, Git). Physical phone test abhi baaki hai.
- ✅ Phase 2: architecture, schema, API design, UI design system, monorepo, docs
- ⏳ Phase 3: implementation (`docs/13-phase3-roadmap.md`), approval ke baad shuru hoga

## Documents
| # | Doc |
|---|---|
| 01 | [System Architecture](docs/01-system-architecture.md) |
| 02 | [Technology Stack](docs/02-technology-stack.md) |
| 03 | [Folder Structure](docs/03-folder-structure.md) |
| 04 | [ER Diagram](docs/04-er-diagram.md) |
| 05 | [PostgreSQL Schema](docs/05-database-schema.md) · [`schema.prisma`](database/prisma/schema.prisma) |
| 06 | [Role & Permission Matrix](docs/06-role-permission-matrix.md) |
| 07 | [API Architecture](docs/07-api-architecture.md) |
| 08 | [Authentication Flow](docs/08-auth-flow.md) |
| 09 | [Multi-Branch Data Access](docs/09-multi-branch-access.md) |
| 10 | [UI/UX Module Map](docs/10-ui-ux-module-map.md) |
| 11 | [Local Development Setup](docs/11-local-dev-setup.md) |
| 12 | [Security Checklist](docs/12-security-checklist.md) |
| 13 | [Phase 3 Roadmap](docs/13-phase3-roadmap.md) |

Offline HTML copies of the visual designs: `docs/artifacts/`.

## Golden rules
1. Paisa hamesha `NUMERIC(12,2)`, aur payments kabhi edit ya delete nahi hongi
2. Har sensitive kaam ki authorization server par hogi. Frontend ke bheje `branchId` par bharosa nahi
3. Secrets sirf `.env` mein, jo kabhi commit nahi hogi
4. Database sirf `localhost` par, phone sirf API se baat karega
