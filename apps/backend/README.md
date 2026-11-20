# apps/backend — SyntaxWorld API (NestJS + Prisma + PostgreSQL)

Modular monolith. Base URL `http://127.0.0.1:4000/api/v1` · Swagger `/api/v1/docs` · Prisma schema: `prisma/schema.prisma`.

Status: Phase 3 foundation ban chuka hai: auth, RBAC, tenant/branch isolation, institute, branches, staff, users, files aur audit.

| Kaam | Command |
|---|---|
| Dev server | `npm run start:dev` |
| Build + start | `npm run build; npm start` |
| Typecheck / lint | `npm run typecheck` · `npm run lint` |
| Tests | `npm test` · `npm run test:e2e` (sirf `*_test` DB) |
| Prisma | `npx prisma generate` · `npx prisma migrate status` · `npx prisma db seed` |
| Pehla Super Admin | `npx tsx prisma/create-super-admin.ts` |
| Naya institute | `npx tsx prisma/create-institute.ts` |

Poori guide: [`docs/phase-3/`](../../docs/phase-3/01-backend-setup.md)
