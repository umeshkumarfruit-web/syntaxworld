# P3-01 · Backend Setup (Windows, local)

Yeh guide naye PC par backend ko zero se chalane ke liye hai. Har command **PowerShell** mein chalegi.

## 1. Zaroori software (sab free)
| Software | Version (tested) | Check command |
|---|---|---|
| Node.js LTS | 24.22.3 (min 24.9 - Jest ESM ke liye) | `node -v` |
| npm | 11.x | `npm -v` |
| PostgreSQL | 18 | `& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' --version` |
| Git | any | `git --version` |

## 2. Code aur packages
```powershell
cd C:\CoachingERP\syntaxworld
npm ci
```
`npm ci` lockfile ke exact versions install karta hai. npm 11 install-scripts block karta hai. Yeh theek hai, kyunki argon2 aur Prisma ke prebuilt binaries bina scripts ke bhi chalte hain.

## 3. Database aur .env (pehli baar)
PostgreSQL setup: [P3-02](02-postgresql-setup.md). Short mein:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\auto-setup-local-db.ps1   # Windows UAC poochega
```
Yeh script random passwords banati hai aur `apps\backend\.env`, `apps\backend\.env.test` aur `%APPDATA%\postgresql\pgpass.conf` likhti hai. Password kabhi screen par nahi aata.

## 4. Schema, seed, Super Admin
```powershell
cd apps\backend
npx prisma generate              # TypeScript client banao (src/generated, git ignored)
npx prisma migrate deploy        # tables + safety triggers
npx prisma db seed               # permissions, 4 roles, pehla institute "Syntax World"
npx tsx prisma/create-super-admin.ts   # aapka email -> password SIRF EK BAAR dikhega
```
Naya institute (doosra tenant) jodna ho: `npx tsx prisma/create-institute.ts`, phir usi slug ke liye `create-super-admin.ts`.

## 5. Chalana
```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npm run start:dev          # code badlo -> auto restart
# ya production jaisa:
npm run build; npm start
```
| URL | Kya |
|---|---|
| `http://127.0.0.1:4000/api/v1/health` | API + DB status |
| `http://127.0.0.1:4000/api/v1/docs` | Swagger (sirf jab `SWAGGER_ENABLED=true` aur production nahi) |

Port 3000 is PC par EonVPN service ka hai, isliye API **4000** par chalti hai (tests 4100).

## 6. Roz ke commands
| Kaam | Command (folder `apps\backend`) |
|---|---|
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| Format | `npm run format` |
| Unit tests | `npm test` |
| E2E tests (test DB) | `npm run test:e2e` |
| Backup | `powershell -ExecutionPolicy Bypass -File ..\..\scripts\backup-db.ps1` |

## 7. Phone se API (development)
**USB (recommended):** `adb reverse tcp:4000 tcp:4000`. Iske baad phone par `http://localhost:4000/api/v1` chalega.

**Same Wi-Fi:** `.env` mein `HOST=0.0.0.0` karein. Windows Firewall mein **sirf port 4000, sirf Private network** allow karein, aur app mein `http://<PC-LAN-IP>:4000/api/v1` daalein. Port 5432 (database) kabhi nahi kholna. Public tunnel (ngrok waghera) default mein use nahi karna.

## Folder map (backend)
```
apps/backend/
  prisma/            schema.prisma, migrations/, seed.ts, create-super-admin.ts, create-institute.ts
  src/
    config/          env validation (zod)
    database/        PrismaService, seed-core (permissions/roles sync)
    access/          permission catalog, AccessContext, branch scope helpers
    auth/            login/refresh/logout/reset, guards, argon2, tokens
    audit/           audit_logs writer (secrets scrub)
    common/          errors, request id, decorators, pagination
    institute/ branches/ staff/ users/   Phase 3 APIs
    storage/         file storage driver + /files
    messaging/       MessageSender (none | dev-outbox)
  test/              e2e tests (sirf *_test DB par chalte hain)
```
