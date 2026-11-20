# P3-07 · Tenant & Branch Isolation

**Tenant = institute.** Syntax World pehla tenant hai, lekin code mein kahin bhi "sirf Syntax World" hardcoded nahi hai. Naya tenant `prisma/create-institute.ts` se banta hai.

## Teen layer
| Layer | Kaise |
|---|---|
| 1. Identity | `instituteId` **hamesha token + DB se** aata hai (`AccessContext`). Client ka bheja `instituteId` DTO whitelist mein nahi hai, isliye request 400 ho jaati hai |
| 2. Har query | Har service query mein `instituteId: ctx.instituteId` hota hai. Branch wale data par `branchIdsWhere(ctx)` lagta hai (`src/access/scope.ts`) |
| 3. Database | 32 composite foreign keys `(institute_id, id)` hain, isliye ek tenant ka record doosre tenant ke record se jud hi nahi sakta |

**RLS (PostgreSQL Row-Level Security) abhi ACTIVE NAHI hai.** Isolation application layer (upar ke 1 aur 2) aur composite FKs se hoti hai. RLS ek future hardening step hai, aur jab tak use test na kiya jaaye, use active nahi maana jaayega.

## Branch scope
| Role | `branchScope` |
|---|---|
| Super Admin (`branch_id` null) | `'all'`, yani institute ki saari branches |
| Branch Admin / Trainer | Sirf un branches ki list jahan role hai. Inactive ya deleted branch hata di jaati hai |

## Jawab kaisa hota hai (existence leak nahi)
| Situation | Jawab |
|---|---|
| Doosre institute ka record (`:id`) | **404**, record ka hona bhi pata nahi chalta |
| Apne institute ka, par scope ke bahar ka record (BA ne doosri branch khola) | **404** |
| Request body ya filter mein scope ke bahar ka `branchId` (apne institute ka) | **403 `BRANCH_SCOPE_DENIED`** |
| Request mein doosre institute ka `branchId` | **404** |
| Galat UUID | **400** |

## Tests jo yeh sab saabit karte hain
`test/organisation.e2e-spec.ts` (18 tests) aur `test/phase3-extras.e2e-spec.ts` (10 tests). Inme har baar do naye random institutes banaye jaate hain:
- Institute A ka Super Admin Institute B ki branch, staff, users aur files nahi dekh sakta (404).
- B ka Super Admin A ke user ko role nahi de sakta aur block nahi kar sakta (404).
- Branch Admin (branch A) ki list mein sirf branch A dikhti hai. Branch B ka trainer ya student khole to 404, aur branch B mein staff banaye to 403.
- Settings badalne se doosre institute par koi asar nahi padta.
- Same branch code (`BR9`) do alag institutes mein ban sakta hai, kyunki code sirf institute ke andar unique hai.
- Files: doosre tenant ka download 404 deta hai. Doosre trainer ki file bhi 404 deti hai.

## Naya module likhte waqt checklist
1. Service ke har method mein `ctx: AccessContext` lo. `instituteId` body se kabhi mat lo.
2. List: `where: { instituteId: ctx.instituteId, branchId: branchIdsWhere(ctx) }`
3. Ek record: `findFirst({ where: { id, instituteId: ctx.instituteId, ... } })`. Na mile to 404.
4. Body mein aaya branchId: `assertBranchInScope(ctx, branch)`
5. Do institutes wala e2e test likho.
