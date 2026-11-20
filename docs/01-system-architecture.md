# 01 · System Architecture — SyntaxWorld

## Ek nazar mein
```mermaid
flowchart LR
  M["Flutter App<br/>Student + Trainer"] -- "HTTPS + Bearer JWT" --> API
  W["Next.js Admin Panel<br/>Super Admin + Branch Admin"] -- "HTTPS + httpOnly cookie + CSRF" --> API
  API["NestJS API /api/v1<br/>modular monolith"] --> DB[("PostgreSQL 18<br/>via Prisma")]
  API --> FS["File storage<br/>dev: local disk · prod: S3-compatible"]
  GW["Payment gateway (future)"] -- "signed webhook" --> API
```
**Rule:** Mobile app aur admin panel sirf API se baat karte hain. Database aur files kabhi seedhe expose nahi hote.

## Kyun modular monolith?
- Ek hi NestJS server, andar alag-alag modules. 8 GB RAM par aasani se chalega, ek baar mein deploy ho jayega, aur debugging simple rahegi.
- Har module ki apni boundary hai (controller → service → Prisma). Zaroorat padi toh future mein kisi module ko alag service bana sakte hain.

## Backend modules
| Group | Modules |
|---|---|
| Core | `config`, `prisma`, `common` (guards, decorators, filters, interceptors, pipes), `audit` |
| Identity | `auth`, `users`, `roles`, `devices` |
| Organisation | `institutes`, `branches`, `staff` |
| Academic | `students`, `courses`, `batches`, `enrollments` |
| Finance | `fees`, `payments`, `refunds`, `cash-closings`, `expenses`, `salary` |
| Operations | `attendance`, `leave`, `holidays` |
| Learning | `files`, `materials`, `lectures`, `assessments`, `assignments` |
| Communication | `announcements`, `notifications` |
| Insight | `reports`, `dashboard` |

## Request ka safar (har request)
1. **Rate limit** (`@nestjs/throttler`)
2. **Auth guard**: JWT verify karta hai, token se `userId`, `instituteId`, `sessionId` nikalta hai
3. **AccessContext**: user ke `user_roles` se `branchIds` (ya ALL) aur permissions banata hai (request-scoped cache)
4. **Permission guard**: `@RequirePermission('fees.collect')`
5. **Validation pipe**: DTO whitelist, unknown fields reject
6. **Service**: har query mein `instituteId` + branch scope filter, aur paise wale kaam `prisma.$transaction` mein
7. **Audit interceptor**: sensitive actions ke before/after values `audit_logs` mein
8. **Exception filter**: ek hi error format, `requestId` ke saath

## Environments
| | Local (abhi) | Production (baad mein) |
|---|---|---|
| API | `http://localhost:4000` (port 3000 is PC par EonVPN ka hai) | HTTPS domain |
| Admin web | `http://localhost:3001` | HTTPS domain |
| DB | PostgreSQL 18, sirf `localhost` par | Managed PostgreSQL + daily backup |
| Files | `storage/` folder (git ignored) | S3-compatible bucket |
| Cost | ₹0 | Phase 3 ke baad decide hoga |
