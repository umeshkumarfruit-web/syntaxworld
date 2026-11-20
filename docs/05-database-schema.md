# 05 · PostgreSQL Schema

- File: `database/prisma/schema.prisma` · Prisma **7.10.1** · PostgreSQL **18**
- Status: `prisma validate` ✅ pass. Asli migration Phase 3 mein local DB par chalegi.
- Known quirk: is PC par `prisma migrate diff --from-empty --to-schema ... --script` kuch output nahi deta (1-model schema ke saath bhi). Isliye SQL `prisma migrate dev` se verify hoga.

## Conventions
| Cheez | Faisla |
|---|---|
| Primary key | UUID v7 (`@default(uuid(7))`), time-sorted |
| Money | `Decimal(12,2)` = `NUMERIC(12,2)`. Float kahin nahi. API mein string (`"1500.00"`) |
| Time | `timestamptz`, UTC mein save, IST mein dikhana |
| Names | PostgreSQL mein snake_case (`@@map`/`@map`), code mein camelCase |
| Tenant isolation | Parents par `@@unique([instituteId, id])`, children composite FK se jude |
| Soft delete | `deleted_at`: institutes, branches, users, profiles, courses, batches, materials, assessments, assignments, expenses, files |
| Append-only | payments, payment_allocations, receipts, gateway_events, audit_logs |
| Delete behaviour | Default `onDelete: Restrict`. Cascade sirf pure child rows par (question options, fee plan template rows, role permissions) |

## Race-free numbering
`branch_counters (branch_id, counter_type, year)`:
`UPDATE ... SET last_value = last_value + 1 RETURNING last_value`, usi transaction mein jisme student ya payment ban rahi hai.
Format: `STU-BR01-2026-00042`, `RCP-BR01-2026-000123`.

## Cash payment transaction (ek hi `$transaction`)
1. Fee account row lock karo (`SELECT ... FOR UPDATE`)
2. `amount <= balance` check
3. `payments` insert (`idempotency_key` unique)
4. Purani EMI pehle: `payment_allocations` + `fee_installments` update
5. `student_fee_accounts.paid_amount / balance_amount` update
6. Receipt number counter → `receipts` insert
7. `audit_logs` insert

Kuch bhi fail hua toh sab rollback.

## Raw SQL (Phase 3, `database/sql/`)
Triggers (immutability), CHECK constraints, NULL scope ke liye partial unique indexes, due EMIs par partial index, aur ek app DB role jiske paas finance tables par DELETE permission na ho.

## Files
Video ya PDF database mein nahi jayegi. `files` table mein sirf metadata rahega: storage_key, mime, size, sha256 aur scan_status.
