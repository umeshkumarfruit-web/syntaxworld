# P3-08 · API Endpoints (Phase 3)

Base URL: `http://127.0.0.1:4000/api/v1` · Live docs: `/api/v1/docs` (Swagger) · Auth header: `Authorization: Bearer <accessToken>`

Yeh list chalte hue app ke Swagger document se nikali gayi hai (35 endpoints).

## Response format
```json
{ "data": { ... } }                                  // ek record
{ "data": [ ... ], "meta": { "page": 1, "pageSize": 20, "total": 57 } }   // list
{ "error": { "code": "BRANCH_SCOPE_DENIED", "status": 403, "message": "...", "details": [], "requestId": "..." } }
```
Har response ke saath `X-Request-Id` header aata hai. Lists `?page=&pageSize=` (max 100) aur `&q=` (search) leti hain.

## Endpoints
SA = Super Admin, BA = Branch Admin, TR = Trainer, ST = Student

| Method | Path | Kaun | Permission | Note |
|---|---|---|---|---|
| GET | `/health` | public | - | API + DB status |
| POST | `/auth/login` | public | - | 5/min |
| POST | `/auth/register` | public | - | Student self-register, 3/10min |
| POST | `/auth/refresh` | public | - | Rotation + reuse detection |
| POST | `/auth/logout` | login | any | |
| POST | `/auth/logout-all` | login | any | |
| GET | `/auth/me` | login | any | Roles, scope, permissions |
| POST | `/auth/change-password` | login | any | |
| POST | `/auth/forgot-password` | public | - | Hamesha 202 |
| POST | `/auth/reset-password` | public | - | 204, token ek baar |
| GET | `/me/sessions` | login | any | Apne devices |
| DELETE | `/me/sessions/{id}` | login | any | Apna hi session |
| GET | `/institute` | SA, BA | `institute.read` | Apna institute + settings |
| PATCH | `/institute/settings` | SA | `institute.settings.update` | Naam, timezone, BA discount %, geofence, receipt footer, branding |
| GET | `/branches` | SA, BA, TR | `branches.read` | Scope wise |
| POST | `/branches` | SA | `branches.create` | Code unique per institute (409) |
| GET | `/branches/{id}` | SA, BA, TR | `branches.read` | Scope ke bahar 404 |
| PATCH | `/branches/{id}` | SA | `branches.update` | `isActive` se on/off |
| DELETE | `/branches/{id}` | SA | `branches.delete` | Soft delete. Running/upcoming batch ya pending fees hon to 409 `BRANCH_IN_USE` |
| GET | `/staff` | SA, BA | `staff.read` | `?branchId&staffType&status&q` |
| POST | `/staff` | SA, BA | `staff.create` | `temporaryPassword` sirf is response mein, ek baar |
| GET | `/staff/{id}` | SA, BA | `staff.read` | Salary sirf `salary.read` wale ko |
| PATCH | `/staff/{id}` | SA, BA | `staff.update` | Salary sirf SA |
| PATCH | `/staff/{id}/status` | SA, BA | `staff.block` | Block karte hi saare sessions revoke |
| POST | `/staff/{id}/roles` | SA | `roles.assign` | `{roleId, branchId|null}`. Khud ko nahi |
| DELETE | `/staff/{id}/roles/{userRoleId}` | SA | `roles.assign` | Aakhri SA protected |
| GET | `/roles` | SA | `roles.read` | System + tenant roles |
| GET | `/permissions` | SA | `roles.read` | 81 permissions |
| GET | `/users/me` | login | any | `/auth/me` jaisa |
| GET | `/users` | SA, BA | `staff.read` + `students.read` | `?type=staff|student&status&q` |
| GET | `/users/{id}` | SA, BA | `staff.read` + `students.read` | |
| PATCH | `/users/{id}/status` | SA, BA | `staff.block` | Admin accounts sirf SA. Students ke liye `students.update` |
| POST | `/files` | sab roles | `files.upload` | multipart `file`. Sirf JPG/PNG/WEBP/PDF (asli bytes check). Default limit 10 MB |
| GET | `/files/{id}` | uploader, SA, BA | login | Metadata |
| GET | `/files/{id}/content` | uploader, SA, BA | login | Hamesha `attachment` + `nosniff` |

## Master prompt ke naam se mapping
| Prompt mein | Yahan |
|---|---|
| `POST /institutes` | `prisma/create-institute.ts`. Public API se tenant nahi banta, platform admin panel aane tak yahi rasta hai |
| `GET /institutes/me`, `GET/PATCH /institutes/:id` | `GET /institute`, `PATCH /institute/settings`. Approved Phase 2 design ke hisaab se `:id` nahi hai, kyunki apna institute token se aata hai aur doosre tenant ka ID daalne ka rasta hi nahi hota |
| `PATCH /users/:id` | Staff: `PATCH /staff/:id`. Student profile edit students module (Phase 4) mein aayega |

## Abhi nahi bana (agle phase)
Students/admission, courses, batches, fees/payments, attendance, LMS, notifications, custom roles (`POST /roles`, `PUT /roles/:id/permissions`).
