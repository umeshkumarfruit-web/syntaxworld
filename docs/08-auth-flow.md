# 08 · Authentication Flow

## Login aur token rotation
```mermaid
sequenceDiagram
  participant App as Flutter / Web
  participant API as NestJS API
  participant DB as PostgreSQL
  App->>API: POST /auth/login {instituteSlug, identifier, password, device}
  API->>DB: user find (institute + email/phone), lock check
  API->>API: argon2id.verify(password)
  API->>DB: auth_sessions insert, refresh_tokens insert (sha256 hash)
  API-->>App: accessToken (15 min) + refreshToken (30 din)
  Note over App: Mobile: flutter_secure_storage · Web: httpOnly cookie
  App->>API: GET /students (Bearer access)
  API-->>App: 200
  App->>API: koi request → 401 TOKEN_EXPIRED
  App->>API: POST /auth/refresh {refreshToken}
  API->>DB: token hash find, used_at NULL? session active?
  API->>DB: old.used_at = now, naya token insert, old.replaced_by = new
  API-->>App: naya access + naya refresh
```

## Chori pakadna (reuse detection)
```mermaid
sequenceDiagram
  participant Thief as Chor (purana token)
  participant API as NestJS API
  participant DB as PostgreSQL
  Thief->>API: POST /auth/refresh {already-used token}
  API->>DB: token mila, lekin used_at already set hai
  API->>DB: poora auth_session revoke, activity_logs: token_reuse
  API-->>Thief: 401 — asli user ko bhi dobara login karna padega
```

## Niyam
- Password **Argon2id** se hash hota hai. Plain password kabhi log ya save nahi hota.
- Access token chhota (15 min) rehta hai aur usme sirf `sub`, `inst`, `sid` hote hain. Permissions token mein nahi rakhte, server har request par DB se laata hai (cached), taaki role badalte hi turant lagu ho.
- Refresh token DB mein sirf **sha256 hash** ke roop mein save hota hai.
- Password change ya block hone par us user ke saare sessions revoke ho jaate hain.
- 10 galat login ke baad account 15 minute lock, aur har failed login `activity_logs` mein.
- JWT secrets sirf backend ke `.env` mein rehte hain. Flutter ya Next.js code mein kabhi nahi.
- Mobile app Dio interceptor mein **ek hi refresh** chalayega (lock), taaki ek saath kai 401 aane par bhi multiple refresh na hon.
