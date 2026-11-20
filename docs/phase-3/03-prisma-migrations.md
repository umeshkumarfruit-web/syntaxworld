# P3-03 · Prisma & Migrations

| Cheez | Value |
|---|---|
| Prisma | 7.10.1 (stable; 8.x RC jaan-boojh kar nahi) |
| Schema | `apps/backend/prisma/schema.prisma` |
| Config | `apps/backend/prisma.config.ts` - `.env` padhta hai; `DOTENV_CONFIG_PATH=.env.test` se test DB |
| Client | `prisma-client` generator, `moduleFormat = "cjs"`, output `src/generated/prisma` (git ignored, `npx prisma generate` se banta hai) |
| Driver | `@prisma/adapter-pg` (pool max 10) |

## Migrations (order mein)
| Migration | Kya hai |
|---|---|
| `20261120093725_init` | 60 tables, 39 enums, 124 foreign keys (32 composite = tenant-safe), 153 indexes. Paisa `NUMERIC(12,2)`, float kahin nahi |
| `20261120093749_integrity_guards` | **Khaali** - galti se apply ho gayi thi. Applied migration kabhi edit nahi karte, isliye rehne di |
| `20261120093915_integrity_guards_sql` | Asli guard SQL: triggers, CHECKs, partial indexes ([P3-02](02-postgresql-setup.md)) |

## Commands (folder `apps\backend`)
| Kaam | Command |
|---|---|
| Schema sahi hai? | `npx prisma validate` |
| Client banao | `npx prisma generate` |
| Status | `npx prisma migrate status` |
| Dev DB par apply | `npx prisma migrate deploy` |
| Test DB par apply | `$env:DOTENV_CONFIG_PATH='.env.test'; npx prisma migrate deploy; $env:DOTENV_CONFIG_PATH=$null` |
| Naya migration (dev) | schema badlo -> `npx prisma migrate dev --name <naam> --create-only` -> SQL padho -> `npx prisma migrate dev` |
| Seed (idempotent) | `npx prisma db seed` |

## Rules
1. **Applied migration kabhi edit ya delete nahi karna.** Galti ho to naya migration likho.
2. `--create-only` se pehle SQL dekho, phir apply karo. Migration file likhna aur use apply karna ek saath (parallel) mat chalao. Yahi galti `_integrity_guards` wale khaali migration ki wajah thi.
3. `prisma migrate reset` aur `db push --force-reset` data mita dete hain. **Inhe owner ki permission ke bina kabhi nahi chalana.**
4. Har schema change ke baad: `generate` -> `typecheck` -> `test:e2e`.

## Seed kya karta hai (`prisma/seed.ts`)
1. `src/access/permission-catalog.ts` ki 81 permissions DB mein sync karta hai.
2. 4 system roles banata hai aur unki permissions exact catalog jaisi rakhta hai (Super Admin 79, Branch Admin 64, Trainer 28, Student 10).
3. Pehla tenant "Syntax World" (slug `syntax-world`, branch `BR01 Main Branch`) **sirf tab** banata hai jab woh pehle se na ho. Maujood data ya branding kabhi overwrite nahi hoti.
4. Seed **koi user ya password nahi banata.**

## Known warning
Tests mein `pg` ki yeh warning aati hai: `DeprecationWarning: Calling client.query() when the client is already executing a query`. Yeh `@prisma/adapter-pg` ke andar se aati hai, jab Prisma ek transaction mein queries saath-saath bhejta hai. Hamara code iski wajah nahi hai. `pg` queries ko line mein laga kar chalata hai, isliye results sahi aate hain. Jab Prisma ka fix aaye, upgrade karenge.
