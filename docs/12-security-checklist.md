# 12 · Security Checklist

Har item Phase 3 mein implement aur **test** hoga. `[ ]` = pending.

## Authentication
- [ ] Argon2id password hashing, minimum 8 characters, common-password check
- [ ] Access JWT 15 min, refresh 30 din, rotation + reuse detection → session revoke
- [ ] Refresh token DB mein sirf sha256 hash ke roop mein
- [ ] Login rate limit + 10 galat try ke baad 15 min lock + `activity_logs`
- [ ] Password change / block → saare sessions revoke
- [ ] Web: httpOnly + Secure + SameSite=Lax cookie, CSRF token

## Authorization
- [ ] Har endpoint par `@RequirePermission` (default deny: bina decorator wala route test fail kare)
- [ ] `instituteId` sirf token se; `branchId` scope check; cross-tenant ID par 404
- [ ] Trainer: sirf assigned batches · Student: sirf khud ka data
- [ ] Koi khud ko role nahi de sakta; aakhri Super Admin protected
- [ ] Cross-branch / cross-tenant automated tests (`docs/09`)

## Input & API
- [ ] DTO validation whitelist + forbidNonWhitelisted
- [ ] Pagination max 100, sort fields allowlist
- [ ] Helmet security headers, strict CORS (sirf admin-web origin)
- [ ] Error response mein stack trace kabhi nahi
- [ ] Idempotency-Key on payments/refunds/discounts

## Finance
- [ ] NUMERIC money, API mein string
- [ ] Payment transaction with row lock; amount ≤ balance
- [ ] Triggers: payment amount immutable; allocations/receipts/audit no UPDATE/DELETE
- [ ] App DB role ke paas finance tables par DELETE nahi
- [ ] Void/refund: Super Admin + reason + audit
- [ ] Gateway (future): sirf signed webhook / server-side verification; card/CVV kabhi store nahi

## Files
- [ ] MIME + extension + magic bytes + size limit check
- [ ] Random storage key, original naam sirf metadata mein
- [ ] Download sirf API se, enrollment check, 5 min signed link
- [ ] Storage folder web root ke bahar

## Attendance
- [ ] Location sirf check-in/out par; continuous tracking nahi
- [ ] Server time, registered device, mock-location flag, accuracy → verdict
- [ ] GPS spoof ho sakta hai: suspicious entries admin review ke liye
- [ ] Corrections: reason + before/after audit

## Data & ops
- [ ] Secrets sirf `.env` (git ignored); `.env.example` mein koi asli value nahi
- [ ] Frontend (Flutter/Next) mein koi DB credential ya secret nahi
- [ ] PostgreSQL `listen_addresses = 'localhost'`
- [ ] Daily `pg_dump` backup script + restore test
- [ ] Audit logs: payments, discounts, refunds, voids, role changes, attendance corrections, student edits
- [ ] `npm audit` / `flutter pub outdated` har milestone par
- [ ] Student personal data (phone, address, documents) trainer ko limited fields mein
