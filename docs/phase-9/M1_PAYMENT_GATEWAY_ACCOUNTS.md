# Phase 9 · M1: Branch payment gateway accounts

Har branch apna **khud ka Razorpay account** (Option A, `direct_keys`) ERP se jodti hai. Us branch ke students ki online fees seedha usi account mein settle hongi. Online payment ka flow M2 mein aayega. M1 sirf account jodna, test karna, activate karna aur band karna sambhalta hai.

## Local setup (ek baar)

```powershell
cd C:\CoachingERP\syntaxworld
# 1. Backup (hamesha migration se pehle)
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
# 2. .env aur .env.test mein PAYMENT_SECRETS_KEY jodo (pehle se ho toh kuch nahi badalta)
powershell -ExecutionPolicy Bypass -File scripts\add-payment-secrets-key.ps1
# 3. Naya table + permissions
cd apps\backend
npx prisma migrate deploy
npx prisma db seed
# 4. API restart
npm run build
npm start
```

- `migrate deploy` sirf naya table `payment_gateway_accounts` jodta hai. Purana data nahi chhuta. **`migrate reset` kabhi mat chalana.**
- `db seed` 3 naye permissions roles mein jodta hai. Isko dobara chalana safe hai.

## Environment variables

| Name | Zaroori? | Kya hai |
|---|---|---|
| `PAYMENT_SECRETS_KEY` | Gateway ke liye haan | 32 random bytes (base64). Isi se secrets encrypt hote hain. Nahi hai toh gateway save par `503 PAYMENT_SECRETS_NOT_CONFIGURED` aata hai, baaki app chalti rehti hai |
| `PAYMENT_SECRETS_KEY_PREVIOUS` | Sirf rotation ke dauran | Purani key (sirf decrypt ke liye) |
| `PAYMENTS_LIVE_ENABLED` | Nahi (default `false`) | `true` ke bina live account activate ya edit nahi hota. Dev mein hamesha `false` rakho |
| `PUBLIC_API_URL` | Nahi | Jaise `https://api.syntaxworld.in`. Settings page par poora webhook URL dikhane ke liye |

⚠️ `PAYMENT_SECRETS_KEY` kho gayi ya badal gayi, toh saved secrets padhe nahi jayenge (`PAYMENT_SECRET_UNREADABLE`). Phir har branch ko keys dobara daalni padengi. Iska backup password manager mein rakho.

## Key rotation (encryption key badalna)

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
# .env: purani key -> PAYMENT_SECRETS_KEY_PREVIOUS, nayi key -> PAYMENT_SECRETS_KEY
npx tsx prisma/rotate-payment-secrets.ts          # dry run: sirf ginti
npx tsx prisma/rotate-payment-secrets.ts --apply  # re-encrypt (ek transaction)
# Phir PAYMENT_SECRETS_KEY_PREVIOUS hata do aur API restart karo
```

## Branch Admin: setup steps (Admin web → Settings → Payment gateway)

1. Branch apna Razorpay account banaye aur KYC karaye (branch ka bank account). Settlement wahin hoga.
2. Razorpay Dashboard **Test Mode** → Account & Settings → API Keys → Key ID + Key Secret generate karo.
3. **Connect Razorpay account** dabao, branch aur mode chuno, keys daalo, aur **Save** karo. Status `draft` hoga.
4. **Test connection** dabao. Razorpay se ek read-only call jaati hai (paise ka koi lena-dena nahi). Sahi keys par status `verified` hoga, galat par `error`.
5. Razorpay Dashboard → Webhooks: card par dikha **Webhook URL** daalo, ek secret chuno, aur events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` chuno. Wahi secret **Update keys or details** mein save karo.
6. **Activate online payments** dabao. Status `active` hoga.

## Niyam (backend + database dono mein enforce hote hain)

| Niyam | Kaise |
|---|---|
| Secret kabhi wapas nahi aata | API sirf `keySecretSet` / `webhookSecretSet` deti hai. Audit log mein bhi secret nahi jaata |
| Encryption | AES-256-GCM. AAD = institute + branch + mode, isliye ek branch ka ciphertext doosri branch mein kaam nahi karega |
| BA sirf apni branch | Doosri branch par create `403 BRANCH_SCOPE_DENIED`, aur padhne par `404` |
| Trainer, student, accountant | Koi access nahi (`403`) |
| Live mode | Sirf Super Admin (`finance.gateway.live`) aur `PAYMENTS_LIVE_ENABLED=true` |
| Key ID ka prefix mode se match kare | `rzp_test_` ↔ test, `rzp_live_` ↔ live (API `KEY_ENV_MISMATCH` deti hai, DB CHECK bhi hai) |
| Ek branch, ek active account | DB partial unique index + API `409 GATEWAY_ALREADY_ACTIVE` |
| Ek (branch, mode) par ek current account | Pehle wala disable karo, tabhi naya banega (`409 GATEWAY_ACCOUNT_EXISTS`) |
| Activate ke liye | `verified` status, pichhle 24 ghante mein successful test, aur webhook secret |
| Nayi keys (rotation) | Save hone se **pehle** Razorpay se verify hoti hain. Galat ho toh kuch save nahi hota |
| Webhook secret rotation | Purana secret 24 ghante tak valid rehta hai (Razorpay ke purane retries ke liye) |
| Network fail | Active account band nahi hota (`502 GATEWAY_UNREACHABLE`). Sirf galat keys par status `error` hota hai |
| Delete nahi | DB trigger. Sirf **Disable** (reason zaroori). Branch ya mode kabhi nahi badalta (trigger) |
| Audit | `gateway_account.created / updated / verified / verify_failed / activated / disabled` |

## API (`/api/v1`, Swagger tag: "Finance: payment gateway")

| Method | Path | Permission |
|---|---|---|
| GET | `/finance/gateway-accounts?branchId&status` | `finance.gateway.read` |
| GET | `/finance/gateway-accounts/:id` | `finance.gateway.read` |
| POST | `/finance/gateway-accounts` | `finance.gateway.manage` |
| PATCH | `/finance/gateway-accounts/:id` (reason zaroori) | `finance.gateway.manage` |
| POST | `/finance/gateway-accounts/:id/verify` | `finance.gateway.manage` |
| POST | `/finance/gateway-accounts/:id/activate` | `finance.gateway.manage` (live: + `finance.gateway.live`) |
| POST | `/finance/gateway-accounts/:id/disable` (`{reason}`) | `finance.gateway.manage` |

## Database

Migration `20261126090000_phase9_gateway_accounts`: naye enums `PaymentProvider`, `GatewayIntegrationType`, `GatewayEnv`, `GatewayAccountStatus`, aur table `payment_gateway_accounts`, saath mein partial unique indexes, CHECKs aur no-delete/immutable triggers. Koi purana table nahi badla.

## Tests

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npm test -- src/finance                       # encryption unit tests (6)
npm run test:e2e -- test/phase9-gateway       # gateway e2e (10)
```

E2E tests mein Razorpay **fake** hai, koi asli network call nahi hoti. Inme ye cover hai: role denial, encryption at rest, secret leak check (response + audit), branch/tenant isolation, key prefix, duplicates, live block, activation rules, stale verification, rotation, network failure, disable, DB delete/move block, aur ek-active index.
