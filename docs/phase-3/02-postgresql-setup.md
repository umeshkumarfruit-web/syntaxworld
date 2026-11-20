# P3-02 · PostgreSQL Setup

## Is PC par kya hai
| Cheez | Value |
|---|---|
| Version | PostgreSQL 18 (Windows service) |
| Listen | **sirf `localhost`** (`listen_addresses = 'localhost'`) - `scripts\secure-postgres-localhost.ps1` ne lagaya, backup: `postgresql.conf.bak-20261120-142154` |
| Auth | `pg_hba.conf`: `scram-sha-256` |
| App role | `syntax_world_app` - **superuser NAHI**. `CREATEDB` sirf Prisma ke shadow DB ke liye |
| Databases | `syntax_world_erp` (development) · `syntax_world_erp_test` (sirf automated tests) |

## Passwords kahan hain
- Passwords `scripts\auto-setup-local-db.ps1` ne random banaye hain. Kisi ne type nahi kiye, aur woh kisi doc ya chat mein nahi hain.
- Woh sirf in jagahon par hain:
  - `apps\backend\.env`
  - `apps\backend\.env.test`
  - `%APPDATA%\postgresql\pgpass.conf` (sirf aapke Windows user ko padhne ki permission)
- `pgpass.conf` ki wajah se `psql -w` bina password poochhe chalta hai:
```powershell
$env:PGPASSFILE = "$env:APPDATA\postgresql\pgpass.conf"
& 'C:\Program Files\PostgreSQL\18\bin\psql.exe' -w -h localhost -U syntax_world_app -d syntax_world_erp
```

## Naye PC par setup
1. PostgreSQL 18 install karein (installer ka `postgres` password aap rakhein; yeh scripts usse nahi maangti).
2. Repo root se, normal PowerShell mein:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\secure-postgres-localhost.ps1
   powershell -ExecutionPolicy Bypass -File scripts\auto-setup-local-db.ps1
   ```
   `auto-setup` thodi der ke liye `pg_hba.conf` mein localhost trust lagati hai. Phir role aur DB banati hai (`database/sql/000-create-dev-database.sql`), aur `finally` block mein `pg_hba.conf` wapas pehle jaisa kar deti hai.
3. Agar `auto-setup` na chale, to fallback: `scripts\reset-postgres-password.ps1` (yeh interactive hai).

## Safety rules
- **Port 5432 kabhi bahar mat kholo.** Router, firewall aur public tunnel mein bhi nahi. Phone sirf API (4000) se baat karta hai.
- App kabhi `postgres` superuser se connect nahi karti.
- Test DB ka naam `_test` par khatam hona zaroori hai, warna e2e tests chalne se mana kar dete hain (`test/setup-env.ts`).
- Database reset, drop ya `migrate reset`: **sirf owner ki likhit permission ke baad.**

## Database ke andar ke guards (migration `integrity_guards_sql`)
| Guard | Kya rokta hai |
|---|---|
| 12 triggers | payments ka delete/edit (sirf ek baar void allowed), payment_allocations / receipts / audit_logs mein UPDATE/DELETE, gateway_events edit, TRUNCATE |
| 8 CHECK rules | amount > 0, cash payment par collector zaroori, void fields saath mein, installment `amount_paid` range, discount/refund amounts |
| 3 partial unique/indexes | system role key unique, (user, role) jab branch null ho, unpaid installments index |

Yeh guards restore ke baad bhi wapas aate hain. Yeh test kiya gaya hai: [P3-10](10-backup-restore.md).
