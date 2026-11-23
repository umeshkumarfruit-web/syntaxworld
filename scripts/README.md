# scripts

Windows PowerShell helper scripts. Repo root se chalayein: `powershell -ExecutionPolicy Bypass -File scripts\<naam>.ps1`

| Script | Kaam |
|---|---|
| `secure-postgres-localhost.ps1` | PostgreSQL ko sirf `localhost` par sunne wala banata hai (admin) |
| `auto-setup-local-db.ps1` | Role + dev/test DB banata hai; random passwords; `.env`, `.env.test`, `pgpass.conf` likhta hai (admin, UAC) |
| `reset-postgres-password.ps1` | Fallback: interactive password reset |
| `setup-backend-env.ps1` | `.env` / `.env.test` dobara banana (password aap type karte hain) |
| `backup-db.ps1` | `pg_dump` backup -> `database\backups\` (git ignored), purane backups ka rotation |
| `register-backup-task.ps1` | Roz raat 02:00 par `backup-db.ps1` chalane wala Windows task (log: `database\backups\backup-task.log`) |
| `restore-db.ps1` | Backup ko **naye** database mein restore karna (kabhi overwrite nahi) |

Phone (USB) se API: `adb reverse tcp:4000 tcp:4000`. Details: `docs/phase-3/01-backend-setup.md`.
