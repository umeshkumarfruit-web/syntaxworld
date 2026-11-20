# database/sql

Phase 3 mein pehli `prisma migrate` ke baad yahan aayenge:
1. Finance append-only triggers (payments amount immutable; allocations, receipts, gateway_events, audit_logs: no UPDATE/DELETE)
2. App DB role bina DELETE privilege ke (finance tables)
3. CHECK constraints: amount > 0, cash => collected_by NOT NULL, amount_paid <= amount_due
4. Partial unique indexes: roles(key) WHERE institute_id IS NULL; user_roles(user_id, role_id) WHERE branch_id IS NULL
5. Partial index: fee_installments(due_date) WHERE status <> 'paid'
