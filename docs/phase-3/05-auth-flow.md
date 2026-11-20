# P3-05 · Authentication Flow (jaisa bana hai)

Design: [docs/08-auth-flow.md](../08-auth-flow.md). Yeh doc batata hai ki asal mein kya implement hua hai.

## Tokens
| Token | Format | Umar | Kahan store |
|---|---|---|---|
| Access | JWT HS256. Payload `{sub, inst, sid, typ:'access'}`, issuer `syntax-world-api`, audience `syntax-world-clients` | 15 min | Sirf client memory. Permissions token mein **nahi** hoti |
| Refresh | 32 random bytes (base64url), **JWT nahi** | 30 din | DB mein sirf HMAC-SHA256 (key = `JWT_REFRESH_SECRET`). DB leak ho jaaye to bhi token dobara nahi banaya ja sakta |
| Password reset | JWT HS256, alag key (refresh secret se derive), audience `syntax-world-password-reset` | 15 min | Kahin store nahi (stateless) |

## Login
`POST /auth/login {instituteSlug, identifier (email/phone), password, device?}`
1. Institute slug se tenant milta hai. **Client ka bheja `instituteId` kabhi nahi mana jaata.**
2. Phone ko normalize kiya jaata hai (`98765 43210` ko `+919876543210` banate hain).
3. User na mile tab bhi ek dummy argon2 verify chalta hai, taaki response ke time se account ka pata na chale.
4. Galat password ya blocked/locked account: hamesha ek hi jawab aata hai, `401 INVALID_CREDENTIALS`.
5. 10 galat koshishon ke baad account 15 minute ke liye lock ho jaata hai.
6. Safal login par ek naya `auth_session` banta hai, aur access token + refresh token milte hain. `activity_logs` mein entry hoti hai.

## Refresh (rotation + chori pakadna)
`POST /auth/refresh {refreshToken}`
- Token ka hash DB mein dhoonda jaata hai, phir atomic `updateMany where usedAt IS NULL` se use "used" mark kiya jaata hai, aur naya pair milta hai.
- **Purana (already used) token dobara aaya** to maana jaata hai ki token chori hua hai. Us poore session ko revoke kar dete hain (`token_reuse` log), aur jawab 401 jaata hai.
- Har request par session check hota hai. Logout, block ya password change ke baad purana access token bhi turant 401 deta hai.

## Baaki endpoints
| Endpoint | Kya hota hai |
|---|---|
| `POST /auth/logout` | Is device ka session band |
| `POST /auth/logout-all` | Saare sessions band |
| `GET /auth/me` | User, institute, roles, branch scope, permissions (app ka menu isi se banta hai) |
| `POST /auth/change-password` | Purana password zaroori. Baaki saare devices logout, yeh device chalta rehta hai |
| `POST /auth/register` | Student khud register karta hai. Role `student` hota hai aur branch null; admission ke waqt admin branch dega |
| `POST /auth/forgot-password` | **Hamesha same 202 jawab.** Account active ho to reset token `MESSAGE_DRIVER` se bhejte hain. Blocked account ko kuch nahi jaata |
| `POST /auth/reset-password` | Token + naya password. Details neeche |
| `GET/DELETE /me/sessions` | Apne devices dekhna, aur kisi ek ko logout karna |

## Password reset (bina nayi DB table ke)
- Token mein user ke **current password hash ka fingerprint** (HMAC) hota hai.
- Password badalte hi fingerprint badal jaata hai, isliye wahi token dobara kaam nahi karta. Yani token **sirf ek baar** chalta hai. Do reset ek saath aayein to `updateMany where passwordHash = old` se sirf ek hi jeetega.
- Reset ke baad: saare sessions band, lock aur failed count hat jaate hain, aur `auth.password_reset` audit entry banti hai.
- **Delivery:** abhi koi SMS/email provider nahi hai (₹0). `MESSAGE_DRIVER=dev-outbox` par token `storage/dev-outbox/messages.jsonl` mein likha jaata hai, sirf local testing ke liye. Production se pehle MSG91, SES ya SMTP driver jodna hoga.

## Passwords
- Argon2id (memory 19456 KiB, t=2, p=1).
- Rule: kam se kam 10 characters, kam se kam ek letter aur ek number. Max 128.
- Plain password kahin store ya log nahi hota. Audit logs se `password`, `token`, `secret` jaisi keys apne aap hata di jaati hain.

## Rate limits (per IP)
| Route | Limit |
|---|---|
| login | 5 / minute (IP + institute + identifier par) |
| register, forgot-password | 3 / 10 minute |
| reset-password | 5 / 10 minute |
| refresh | 30 / minute |
| Baaki sab | `THROTTLE_DEFAULT_LIMIT` / minute (default 120) |
