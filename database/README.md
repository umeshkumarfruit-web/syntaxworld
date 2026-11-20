# database

| Folder | Kya hai |
|---|---|
| `prisma/schema.prisma` | Poora PostgreSQL schema (60 tables). Single source of truth |
| `sql/` | Raw SQL jo Prisma nahi likh sakta: triggers, CHECK constraints, partial indexes, DB roles |
| `seeds/` | Development ke liye sample data (roles, permissions, demo institute "syntaxworld") |

Backups yahan **commit nahi** hote (`.gitignore` mein hain). Details: `docs/05-database-schema.md`.
