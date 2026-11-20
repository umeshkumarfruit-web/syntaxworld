# 09 · Multi-Branch Data Access

## Hierarchy
```
Institute (tenant, institute_id)
 ├── Courses (common catalog)          ├── Users → user_roles (user + role + branch_id)
 └── Branches (branch_id)
       ├── Batches → enrollments → fee accounts → payments → receipts
       └── attendance, holidays, expenses, salary, cash closings
```

## Scope = `user_roles.branch_id`
| User | Role | branch_id | Access |
|---|---|---|---|
| Owner | super_admin | NULL | Saari branches |
| Amit | branch_admin | Delhi | Sirf Delhi |
| Priya | trainer | Delhi + Noida (2 rows) | Dono branches ke apne batches |

## Har request par
```mermaid
flowchart TD
  R[Request + JWT] --> T{Token valid?}
  T -- nahi --> E401[401]
  T -- haan --> C["AccessContext<br/>instituteId = token se<br/>branchIds = user_roles se (ya ALL)<br/>permissions"]
  C --> P{Permission hai?}
  P -- nahi --> E403[403 FORBIDDEN]
  P -- haan --> B{"Request ka branchId<br/>scope mein hai?"}
  B -- nahi --> E403b[403 BRANCH_SCOPE_DENIED]
  B -- haan --> Q["Query: WHERE institute_id = ctx<br/>AND branch_id IN ctx.branchIds<br/>(+ trainer: sirf assigned batches,<br/>student: sirf khud)"]
  Q --> N{Record mila?}
  N -- nahi / doosre institute ka --> E404[404]
  N -- haan --> OK[200]
```

## Teen layers ki suraksha
1. **Service layer**: har Prisma query ek scoped helper (`scopedWhere(ctx)`) se banti hai. Bina scope ke query likhna code review mein reject hoga.
2. **Database composite FKs**: `(institute_id, branch_id) → branches(institute_id, id)`. Code mein bug ho tab bhi cross-institute link nahi banega.
3. **PostgreSQL RLS (baad mein)**: `SET LOCAL app.institute_id` ek Prisma interactive transaction ke andar. Pool par shared connection ki wajah se ise dhyan se design karenge. Yeh sirf extra layer hai, app-level checks ki jagah nahi.

## Tests jo Phase 3 mein zaroori hain
- Branch Admin (Delhi) Noida ka student, payment ya batch na padh sake (403/404)
- Trainer kisi doosre ke batch ki attendance na laga sake
- Student kisi doosre student ki fees ya receipt na dekh sake
- Institute A ka user Institute B ki koi bhi ID use kare toh 404
