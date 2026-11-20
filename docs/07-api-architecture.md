# 07 · API Architecture

Poora searchable catalogue (159 endpoints, role filter ke saath): **SyntaxWorld API Design**
→ https://claude.ai/artifact/XeUUpcJtTC8Eq9Yfh5FDwZ · offline copy: `docs/artifacts/syntaxworld-api-design.html`

## Conventions
| Cheez | Niyam |
|---|---|
| Base | `/api/v1` (breaking change aaye toh `/api/v2`) |
| Auth | Mobile: `Authorization: Bearer <access>` · Web: httpOnly cookie + `X-CSRF-Token` |
| Tenant | `instituteId` hamesha token se liya jata hai, request se kabhi nahi. `branchId` filter tabhi chalega jab woh user ke scope mein ho |
| JSON | camelCase, UUID ids, ISO 8601 dates, **paisa string mein** (`"1500.00"`) |
| Idempotency | Paise wale POST (`/payments`, refunds, discounts) par `Idempotency-Key` header zaroori |
| Pagination | Admin lists: `?page&pageSize` (max 100) + `meta.total` · Feeds: `?cursor&limit` + `meta.nextCursor` |
| Filter/sort | `?q=`, `?status=`, `?from=&to=`, `?sort=-createdAt` (allowlist fields) · `?format=csv` |
| Validation | `class-validator` DTOs, `whitelist + forbidNonWhitelisted` |
| Cross-tenant | Doosre institute ki ID par **404** (existence leak nahi hoga) |
| Tracing | Har response mein `X-Request-Id` header |

## Response format
```json
{ "data": { }, "meta": { "page": 1, "pageSize": 20, "total": 134 } }
```
```json
{ "error": { "code": "DISCOUNT_LIMIT_EXCEEDED", "status": 422, "message": "…", "details": [], "requestId": "req_…" } }
```

## Error codes
`VALIDATION_FAILED` 400 · `UNAUTHENTICATED` / `TOKEN_EXPIRED` 401 · `FORBIDDEN` / `BRANCH_SCOPE_DENIED` 403 · `NOT_FOUND` 404 ·
`CONFLICT` / `BATCH_FULL` / `ALREADY_ENROLLED` / `ATTENDANCE_ALREADY_MARKED` 409 ·
`DISCOUNT_LIMIT_EXCEEDED` / `AMOUNT_EXCEEDS_BALANCE` / `OUTSIDE_GEOFENCE` / `DEVICE_NOT_APPROVED` 422 · `RATE_LIMITED` 429 · `INTERNAL_ERROR` 500

## Rate limits
Login 5/min (IP + identifier), 10 galat try → 15 min lock · Register/forgot 3 per 10 min · Upload 20/min · Baaki 120/min per user.

## Modules
Auth (10) · Institute & Branches (7) · Staff/Roles (12) · Students (13) · Academic (18) · Fees & EMI (12) · Payments (13) · Expenses & Salary (8) · Attendance (18) · Files & LMS (11) · Assessments (16) · Communication (9) · Reports & Audit (12)

## Sabse important endpoints
| Method | Path | Kaun | Kaam |
|---|---|---|---|
| POST | `/auth/login` | public | Login, access + refresh token |
| POST | `/auth/refresh` | public | Token rotation |
| POST | `/students` | SA, BA | Admission + Student ID |
| POST | `/enrollments` | SA, BA | Enrollment + fee account + EMI (ek transaction) |
| GET | `/fees/dues?window=today\|week\|overdue` | SA, BA | Due EMI list |
| POST | `/payments` | SA, BA | Cash/UPI collect (Idempotency-Key) |
| POST | `/payments/{id}/void` | SA | Reason ke saath void |
| POST | `/staff-attendance/check-in` | BA, TR | Geofence check-in |
| GET | `/materials/{id}/stream` | enrolled ST | Video stream (har baar access check) |
