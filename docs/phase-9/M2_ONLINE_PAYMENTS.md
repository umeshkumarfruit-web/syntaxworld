# Phase 9 · M2: Student online payments (backend)

Student apni fees online (UPI, card, netbanking) Razorpay Checkout se bharta hai. Paisa **us branch ke apne Razorpay account** mein jaata hai jahan student ka fee account hai (M1 ka active account). Student app ki screens M3 mein aayengi. M2 sirf backend hai.

## Local setup

```powershell
cd C:\CoachingERP\syntaxworld
powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
cd apps\backend
npx prisma migrate deploy      # naya table gateway_orders + 2 nullable columns
npm run build
npm start
```

Migration `20261127090000_phase9_online_payments` sirf jodta hai: enum `GatewayOrderStatus`, table `gateway_orders`, aur `payments.gateway_account_id` / `gateway_events.gateway_account_id` (dono nullable). Purana data nahi badalta. Naye env vars nahi chahiye.

## Flow

```
App ── POST /finance/online-payments/orders { feeAccountId, amount? } ──▶ API
        - sirf apna fee account (warna 404)
        - branch = fee account ki branch (client se kabhi nahi)
        - amount: na diya toh agli EMI ka baaki; min Rs.100 (ya poora balance), max balance
        - branch ka active account nahi -> 409 PAYMENT_GATEWAY_NOT_CONFIGURED
        - wahi amount ka chalu order ho toh wahi lautata hai (double tap safe)
    ◀── { order, checkout: { keyId, orderId, amount (paise), currency, name, prefill } }
App ── Razorpay Checkout ──▶ Razorpay
App ── POST /finance/online-payments/verify { razorpayOrderId, razorpayPaymentId, razorpaySignature }
        - HMAC(order_id|payment_id, branch key secret), timing-safe
        - Razorpay API se payment fetch: order match, status captured (authorized ho toh capture)
Razorpay ── POST /finance/webhooks/razorpay/{gatewayAccountId} ──▶ API
        - raw body HMAC (branch webhook secret, rotation ke 24 ghante purana bhi)
        - x-razorpay-event-id par dedupe (gateway_events)
Reconcile ── har 10 min (order 15 min se purana, 72 ghante tak) + "Check status" button
```

Teeno raaste (verify, webhook, reconcile) ek hi function par aate hain. Woh gateway order row **lock** karke kaam karta hai, isliye ek payment par hamesha **ek hi** Payment, allocation aur receipt banta hai.

Payment `mode=online`, `collectedBy` khaali, receipt number wahi branch counter (`RCP-BR01-2026-00042`). Student ko "Payment received" notification jaata hai, aur Branch Admin ko bhi.

## Order status

| Status | Matlab |
|---|---|
| `created` | Order bana, payment abhi nahi aaya |
| `paid` | Payment ban gaya (final, DB trigger se wapas nahi badal sakta) |
| `failed` | Attempt fail hua. Baad mein capture aaye toh `paid` ho jaata hai |
| `expired` | 30 min mein kuch nahi hua (late capture phir bhi lag jaata hai) |
| `needs_review` | Paisa aa gaya, par fees par nahi lag saka (jaise beech mein cash se bhar di). Staff ko notification jaata hai, aur refund ya adjust karna hota hai (M6) |

## API (`/api/v1`, Swagger tag: "Finance: online payments")

| Method | Path | Kaun |
|---|---|---|
| POST | `/finance/online-payments/orders` | Student (apna account) |
| POST | `/finance/online-payments/verify` | Student (apna order) |
| GET | `/finance/online-payments?status&branchId&feeAccountId&from&to` | Staff: branch scope · Student: apne |
| GET | `/finance/online-payments/:id` | Same |
| POST | `/finance/online-payments/:id/reconcile` | Same ("Check status") |
| POST | `/finance/webhooks/razorpay/:gatewayAccountId` | Razorpay (signature, login nahi) |

Rate limits: orders 10/min, verify 20/min, reconcile 10/min (har student alag, IP + login token se). Iske alawa ek student ke 20 orders per ghanta.

## Suraksha niyam

| Niyam | Kaise |
|---|---|
| Card / UPI details ERP ko nahi milti | Checkout Razorpay ka hai |
| Secret app ko nahi jaata | App ko sirf public `keyId` + `orderId` milta hai |
| Galat branch mein paisa nahi | Order branch ke keys se banta hai, verify/webhook usi account ke secret se. Doosri branch ka secret = invalid |
| Over-payment nahi | Capture ke waqt account lock karke balance dobara check hota hai. Zyada ho toh `needs_review`, Payment nahi banta |
| Amount ki chhed-chhaad nahi | Razorpay amount == order amount (paise) check. DB CHECK `amount_paise = amount*100`. Order amount immutable (trigger) |
| Online payment bina gateway ke nahi | DB CHECK `payments_online_needs_gateway` |
| Delete nahi | `gateway_orders`, `gateway_events`, `payments` par no-delete triggers |
| Audit | `online_payment.order_created / paid / needs_review / signature_invalid`, `payment.collected` |

## Tests

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npm run test:e2e -- test/phase9-online     # 15 tests, Razorpay fake (koi network call nahi)
```

Inme cover hai: gateway na ho toh 409, trainer/staff/doosra student denied, client ka `branchId` reject, amount rules, double-tap reuse, forged signature, verify idempotent, duplicate webhooks (`payment.captured` + `order.paid`), same event id, webhook-only completion, verify+webhook race (exactly one payment), failed → late capture, authorized → capture, needs_review, **Branch A student → Branch A keys, Branch B student → Branch B keys**, list scoping, Razorpay down, DB guards.

## Manual test (aapki Razorpay test keys aane par)

1. M1 steps se branch ka test account active karo. Webhook URL ke liye `PUBLIC_API_URL` public hona chahiye (local PC par ngrok jaisa tunnel). Webhook ke bina bhi verify + reconcile se kaam chalega.
2. Swagger se student token lekar `POST /finance/online-payments/orders` chalao.
3. Razorpay test Checkout (M3 app) ya Razorpay dashboard se pay karo, aur test UPI `success@razorpay` use karo.
4. `GET /finance/online-payments/:id` par `paid` aur receipt number dikhna chahiye.
