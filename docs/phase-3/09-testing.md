# P3-09 · Testing

## Kya chalta hai
| Type | Tool | Command (folder `apps\backend`) | DB |
|---|---|---|---|
| Type check | TypeScript 6 strict | `npm run typecheck` | - |
| Lint | ESLint (no `console`) + Prettier | `npm run lint` | - |
| Unit | Jest 30 + ts-jest | `npm test` | koi nahi |
| E2E | Jest + Supertest (asli Nest app) | `npm run test:e2e` | `syntax_world_erp_test` |

Jest ESM NestJS ke liye `node --experimental-vm-modules` chalata hai, aur iske liye Node 24.9 ya usse upar chahiye. Scripts mein yeh pehle se set hai.

## Safety
- `test/setup-env.ts` `.env.test` load karta hai. Agar DB ka naam `_test` par khatam na ho, to **tests chalne se mana kar dete hain**. Isliye real data wale DB par tests kabhi nahi chalenge.
- Har e2e suite **naye random institutes** banata hai (`test-<label>-<random>`). Kisi doosre data ko na chhuta hai, na mitata hai.
- `database-guards` tests har case ek transaction mein chalate hain aur ant mein rollback karte hain.
- Tests apni files `storage/test-run/` mein rakhte hain, aur messages kahin bhejte nahi (`MESSAGE_DRIVER=none` + spy).

## Last verified run (2026-11-20, Node 24.22.3)
| Suite | Tests | Kya saabit karta hai |
|---|---|---|
| `env.spec` | 6 | Galat env par app start nahi hoti, error mein secret value nahi aati |
| `permission-catalog.spec` | 6 | Permission matrix ke niyam |
| `file-type.spec` | 5 | Magic bytes, file naam ki safai, path traversal guard, overwrite nahi |
| `health.e2e` | 5 | Health + DB, sirf `_test` DB, helmet headers, 404 bina stack trace |
| `database-guards.e2e` | 14 | Triggers aur CHECK rules (payment edit/delete, append-only tables) |
| `auth.e2e` | 22 | Login, lockout, refresh rotation/reuse, logout, default-deny, scope |
| `organisation.e2e` | 18 | Institute, branches, staff, roles, **tenant + branch isolation** |
| `phase3-extras.e2e` | 10 | Files, password reset, users, aakhri Super Admin |
| **Total** | **17 unit + 69 e2e = 86** | Sab pass |

## Tests ne jo asli bugs pakde
- `LocalStorageDriver.get()` galat key par promise reject karne ki jagah seedha throw karta tha. Fix: `async`.
- Download naam saaf karne ka regex `../../etc/passwd` ko `file.pdf` bana deta tha. Fix: sirf asli extension hatao.
- `.gitignore` ka `storage/` pattern `src/storage/` code ko bhi ignore kar raha tha. Fix: `/storage/`.

## Abhi test nahi hua
- Physical Android phone se API (USB/Wi-Fi). Iske liye phone chahiye.
- Load/performance testing, penetration testing.
- Production deployment (HTTPS, backups ka schedule).

## Zaroori niyam: har Prisma query test se chalni chahiye
TypeScript (6.0 + Prisma 7.10) seedhe likhe Prisma types mein galat field pakad leta hai. Lekin `prisma.x.count({ where })` ya `create({ data })` jaise calls ke **andar** galat field pakad nahi paata. Do baar aisa hua:
- `auditLog.create({ data: { after } })`: column ka sahi naam `afterValue` tha
- `studentFeeAccount.count({ where: { studentId } })`: aisa column hai hi nahi, student enrollment ke through juda hai

Dono baar `tsc` pass hua, aur galti e2e test chalne par hi pakdi gayi. **Isliye har naya code path, khaas kar error/409 wale raaste, kam se kam ek e2e test se zaroor chalna chahiye.**
