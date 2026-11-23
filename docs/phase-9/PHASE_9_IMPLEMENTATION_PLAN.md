# Phase 9: Finance & branch-wise payments (implementation plan)

> **Status: approved (2026-11-23).** Decisions D1–D5: suggested options. D6: test keys baad mein (tab tak Razorpay mock).
> Progress: **M1 ho gaya** (`M1_PAYMENT_GATEWAY_ACCOUNTS.md`), **M2 ho gaya** (`M2_ONLINE_PAYMENTS.md`), **M3 ho gaya** (`M3_STUDENT_APP_PAY_FEES.md`). Agla: M4 branch fee structures + late fee.
> Note (M2): Payment row order ke waqt nahi, **capture hone par** banta hai. Pending attempts `gateway_orders` table mein rehte hain, isliye payments list/report mein adhoore payments nahi aate.
> Date: 2026-11-23 · Base commit: `d0608fe`

---

## 1. Inspection summary (Phases 1-8)

| Area | Kya mila | Phase 9 ke liye matlab |
|---|---|---|
| Backend | NestJS + Prisma + PostgreSQL 18, `/api/v1`, Swagger, `ThrottlerModule`, `AuditLog` table, permission-key RBAC (`RequirePermissions`) | Isi pattern par aage badhenge. Naya framework nahi lagega |
| Tenant/branch isolation | `instituteId` har finance table par; composite FK `(institute_id, branch_id)`; `branchIdsWhere(ctx)` helper; SA = saari branches, BA = assigned branch | Naye tables bhi yahi pattern follow karenge |
| Roles | `super_admin`, `branch_admin`, `trainer`, `student`, `accountant` (catalog mein hai) | Trainer ko finance access nahi milega, jaisa ab bhi hai |
| Admin web (Next.js) | Pages: `fees`, `fees/[id]`, `payments`, `finance`, `expenses`, `reports` | Inhe extend karenge. Duplicate pages nahi banenge |
| Student app (Flutter) | `student_fees` screen: balance, EMI, payment history, receipt PDF download. Message: *"Online payment in the app is not available yet."* | Pay Fees, Pending, Refund status yahin jodenge |
| Trainer app | Finance kuch nahi | Koi change nahi |
| LMS (Phase 8) | Signed media links, certificates | Finance se koi takkar nahi |

### Finance jo **pehle se bana hai** (Phase 4/5). Ise reuse karenge, dobara nahi banayenge.

| Feature | Kahan | Status |
|---|---|---|
| Fee plans + EMI template | `FeePlan`, `FeePlanInstallment`, `/fee-plans` | ✅ Hai. **Sirf SA** manage karta hai, aur plan institute-level hai (branch nahi) |
| Student fee account + EMI copy | `StudentFeeAccount`, `FeeInstallment` | ✅ Hai. Plan badalne par purane students nahi badalte |
| Discounts (percent/flat, BA limit 20%, SA approval) | `Discount`, `/fee-accounts/:id/discounts`, `/discounts` | ✅ Hai |
| Offline payment (cash/UPI) + `Idempotency-Key` | `Payment`, `POST /payments` | ✅ Hai. Duplicate UTR blocked |
| EMI allocation (purani EMI pehle) | `PaymentAllocation` (append-only) | ✅ Hai |
| Receipt number race-safe | `branch_counters` → `RCP-BR01-2026-00001` | ✅ Hai |
| Receipt PDF | `/payments/:id/receipt.pdf` (A5, text-only) | ✅ Hai. Logo, batch aur "previously paid" nahi hain |
| Void (SA + reason) | `/payments/:id/void` | ✅ Hai |
| Refund request → approve → mark-paid (offline) | `Refund`, `/refunds` | ✅ Hai. Gateway refund nahi hai |
| Cash closing | `CashClosing`, `/cash-closings` | ✅ Hai |
| Expenses CRUD + bill file + void | `Expense`, `/expenses` | ✅ Hai. Approval status nahi hai |
| Salary | `SalaryRecord` table + `salary.read/manage` permissions | ⚠️ **Sirf table hai.** API/UI nahi hai |
| Gateway webhooks | `GatewayEvent` table (append-only trigger) | ⚠️ **Sirf table hai.** Use nahi ho raha |
| `PaymentMode.online`, `Payment.gatewayOrderId/gatewayPayId` | schema | ⚠️ Columns hain, flow nahi hai |
| Finance report | `GET /reports/finance` + admin `finance` page | ✅ Collected, refunded, net, voided, pending, overdue, branch-wise, mode-wise |
| DB integrity | Triggers: payments/allocations/receipts delete-proof, amount immutable; CHECK `net = gross - discount` | ✅ Strong. Inhe nahi chhedenge |

### Pichhle phases mein mile issues (sirf report kiye hain, kuch badla nahi)

1. **Fee plan branch-level nahi hai.** `FeePlan` par `branchId` nahi hai, aur `fees.plans.manage` sirf SA ke paas hai. Phase 9 requirement kehti hai ki Branch Admin apni branch ke fee structures banaye. Iske liye **permission change chahiye** (Decision D2 dekho).
2. **Encryption key nahi hai.** `.env` mein koi `ENCRYPTION_KEY` nahi hai. Gateway secrets ke liye naya env var chahiye.
3. **Receipt PDF mein ₹ nahi aata** (Helvetica font). "Rs." likhta hai. Ye theek hai, bas jaankari ke liye.
4. **Test APK** (`main_dev.dart`) mein backend `http://192.168.1.20:4000` hardcoded hai. Ye sirf LAN testing ke liye hai. Production build HTTPS-only hai, ye sahi hai.

---

## 2. Razorpay: official docs kya kehti hain (verify kiya)

**Bahut zaroori baat:** sirf Key ID + Secret daal dene se branch-wise alag settlement **apne aap nahi hota**. Paisa usi bank account mein jaata hai jo us **Razorpay merchant account** ke KYC mein laga hai. Isliye har branch ka alag settlement teen tarike se ho sakta hai:

### Option A: Har branch ka apna Razorpay merchant account (direct keys) ⭐ Recommended (shuruaat ke liye)
- Har branch Razorpay par khud sign-up aur KYC karti hai, apna bank account lagati hai, aur Test/Live keys banati hai.
- Branch Admin ERP mein **Key ID + Key Secret + Webhook Secret** daalta hai. Backend inhe **AES-256-GCM** se encrypt karke save karta hai.
- Order hamesha **us branch ke keys se** banta hai, isliye paisa seedha us branch ke bank mein settle hota hai.
- ✅ Kisi special Razorpay approval ki zaroorat nahi. Refunds us branch ke account se hote hain (Refund API).
- ⚠️ Har branch ko alag KYC karni padegi. Ek hi company (PAN) ke multiple Razorpay accounts allowed hain ya nahi, ye **Razorpay support se confirm karna hoga**. Mujhe docs mein iska saaf jawab nahi mila.
- ⚠️ ERP ke paas secrets rahenge, isliye encryption, rotation aur audit zaroori hain (plan mein shaamil hain).

### Option B: Razorpay Route (ek parent account + har branch ek "Linked Account")
- Syntax World HQ ka ek main account hota hai, aur har branch ek Linked Account. Order banate waqt `transfers` mein branch ka linked account diya jaata hai.
- Docs ke hisaab se:
  - Route ke liye **eligibility** chahiye: minimum turnover (FY25/FY26) aur **payer-payee transparency**. Razorpay aapka use-case review karta hai.
  - Linked account penny-test hota hai. Transfers shuru hone se pehle **24 ghante ka cooling period** hai.
  - **Linked account settlement 2 working days** mein hota hai, main schedule kuch bhi ho.
  - **Merchant of record HQ hota hai.** Refund HQ account se jaata hai, aur transfer reversal alag karna padta hai.
- ⚠️ Agar branches ek hi company ki hain (franchise nahi), to "payer-payee transparency" shart par Razorpay mana kar sakta hai. **Ise khud se maan nahi lenge.** Pehle aap Razorpay se approval lo, uske baad hi banayenge.

### Option C: Razorpay Partner OAuth (Technology Partner)
- Syntax World Razorpay Partner banta hai. Branch "Connect with Razorpay" dabaati hai aur OAuth se apna account jodti hai, to ERP ko **secret dekhna hi nahi padta**.
- Access token 90 din chalta hai aur refresh token 180 din. Order `Bearer <access_token>` se banta hai.
- ✅ Sabse secure aur professional tarika. ⚠️ Iske liye **Razorpay Partner program approval** chahiye (client_id/secret).

### Recommendation
- **Phase 9 mein Option A banayenge**, lekin `PaymentGatewayAccount` mein `integrationType` field (`direct_keys | route_linked | partner_oauth`) aur provider adapter pattern rakhenge.
- Baad mein Partner approval mil jaaye to Option C sirf naya adapter likh ke jod sakte hain. Schema nahi todna padega.
- Route (Option B) **tabhi**, jab aap Razorpay se eligibility likhit mein le lo.

### Payment verification (docs ke hisaab se)
- Checkout ke baad: `HMAC_SHA256(order_id + "|" + payment_id, key_secret)` ko `razorpay_signature` se **timing-safe compare** karenge. Iske baad bhi server Razorpay API se payment/order **fetch karke** status aur amount confirm karega. Frontend ki "success" par bharosa nahi karenge.
- Webhook: `X-Razorpay-Signature` = HMAC_SHA256(**raw body**, webhook_secret). Parsed JSON nahi, raw body use hogi.
- Razorpay webhooks **at-least-once** bhejta hai. Isliye `x-razorpay-event-id` par dedupe hoga (`gateway_events` unique), **aur** business action `gatewayPaymentId` par idempotent rahega, kyunki `payment.captured` aur `order.paid` dono ek hi payment ke liye aate hain.
- `payment.failed` ke baad bhi `payment.captured` aa sakta hai. Isliye failed ko final nahi maanenge, reconcile karenge.
- Webhook secret badalne par purane retries ke liye purana secret bhi kuch time tak valid rahega (credential rotation).

---

## 3. Gap analysis (kya banana baaki hai)

| # | Requirement | Abhi | Banana hai |
|---|---|---|---|
| G1 | Branch payment gateway settings | ❌ | Table + encryption + BA settings page + verify connection + test/live + disable + audit |
| G2 | Online payment (order → checkout → verify → allocate → receipt) | ❌ | Backend order/verify API, webhook, reconciliation, Flutter Razorpay Checkout |
| G3 | Branch account ko server se resolve karna | ❌ | `feeAccount.branchId` → active gateway account. Client ka `branchId` kabhi use nahi hoga |
| G4 | Fee structure per branch, components (admission/registration/course/monthly), effective dates, history | Partial (institute-level, single total) | `FeePlan.branchId`, `FeePlanComponent`, `effectiveFrom/To`, versioning |
| G5 | Late fee | ❌ | Authorized late fee charge (BA/SA), audit ke saath. Auto cron nahi |
| G6 | Coupons, scholarships, referral, validity, usage history | Partial (manual discount) | `Coupon`, `CouponRedemption`, `Discount.source` |
| G7 | Offline payment correction | Partial (sirf SA void) | "Correction request" = BA request → SA approve → void + naya entry, audit ke saath |
| G8 | Refund: student request, gateway refund | Partial | Student refund request, Razorpay Refund API (sirf test mode mein), `gatewayRefundId` |
| G9 | Receipts: logo, batch, previously paid, verification | Partial | PDF fields badhana, `verificationCode`, `GET /finance/receipts/verify` |
| G10 | Expense approval / correction | Partial | `status` (pending/approved/rejected/voided), correction workflow |
| G11 | Salary management | ❌ API/UI | Salary records API + UI, adjustments, payment mode/reference, reports |
| G12 | Dashboards: today/month/year, expenses, salary, net, online vs offline, filters | Partial | `/reports/finance` extend karna + BA dashboard + gateway status card |
| G13 | Student app: Pay Fees, Pending, Refund status, Payment details | Partial | Naye screens |
| G14 | Encryption key env + rotation | ❌ | `PAYMENT_SECRETS_KEY` (+ `_PREVIOUS`), key version column |
| G15 | Advance payment | Partial (balance tak allowed) | Balance tak future EMI pay ho sakti hai, ye abhi bhi chalta hai. Balance se zyada **allow nahi** karenge (credit wallet nahi). Confirm karna (D5) |

---

## 4. Proposed database changes (sirf additive migration, koi drop/reset nahi)

Ek naya migration: `20261126090000_phase9_finance`. Existing columns ya tables delete nahi honge. Naye columns nullable ya default ke saath aayenge.

### Naye enums
`PaymentProvider (razorpay)`, `GatewayIntegrationType (direct_keys, route_linked, partner_oauth)`, `GatewayEnv (test, live)`, `GatewayAccountStatus (draft, verified, active, disabled, error)`, `GatewayOrderStatus (created, attempted, paid, failed, expired)`, `FeeComponentKind (admission, registration, course, monthly, late_fee, other)`, `DiscountSource (manual, coupon, scholarship, referral)`, `RefundChannel (offline, gateway)`, `ExpenseStatus (pending, approved, rejected, voided)`, `CorrectionStatus (requested, approved, rejected)`.
Existing enums mein naye values: `SalaryStatus += approved, cancelled`, `CounterType += refund`, `ExpenseCategory += equipment`.

### Naye tables
| Table | Key columns | Guards |
|---|---|---|
| `payment_gateway_accounts` | instituteId, branchId, provider, integrationType, env, keyId, `secretEnc` (bytea), `webhookSecretEnc`, `prevWebhookSecretEnc` + `prevValidUntil`, `encKeyVersion`, merchantRef/linkedAccountId, status, lastVerifiedAt, lastError, createdBy/updatedBy | **Ek branch ka ek hi active account per env** (partial unique index). Secrets kabhi API response mein nahi jayenge |
| `gateway_orders` | paymentId (FK, unique), gatewayAccountId, providerOrderId (unique), amountPaise (bigint), currency, status, attemptCount, expiresAt, lastCheckedAt | Order amount server calculate karta hai |
| `fee_plan_components` | feePlanId, kind, label, amount | amount > 0 |
| `coupons` | instituteId, branchId? (null = sab branches), code (unique per institute), kind, value, validFrom/To, maxUses, perStudentLimit, isActive | `CouponRedemption` unique (couponId, feeAccountId) |
| `coupon_redemptions` | couponId, discountId, feeAccountId | Append-only |
| `payment_corrections` | paymentId, requestedBy, reason, status, decidedBy, replacementPaymentId | Ek payment par ek open correction |
| `salary_adjustments` | salaryRecordId, kind (bonus/deduction), amount, reason, createdBy | Append-only |

### Existing tables mein naye columns
- `fee_plans`: `branchId?` (null = poore institute ka plan, purane plans waise hi rahenge), `effectiveFrom`, `effectiveTo?`, `supersedesId?`
- `fee_installments`: `componentKind?`, `label?`
- `discounts`: `source` (default `manual`), `couponId?`, `validUntil?`
- `payments`: `gatewayAccountId?` (online ke liye zaroori, CHECK se)
- `gateway_events`: `gatewayAccountId?`. Trigger update karenge taaki ye column bhi immutable rahe
- `refunds`: `channel` (default `offline`), `gatewayRefundId?` unique, `gatewayStatus?`, `requestedByStudent` bool
- `receipts`: `verificationCode` (random 10 chars)
- `expenses`: `status` (default `approved`, taaki purane records na badlein), `approvedById?`, `correctionOfId?`
- `salary_records`: `paymentMode?`, `reference?`, `paidById?`, `note?`, `periodFrom/To?`

Saare paise `Decimal(12,2)` mein rahenge. Gateway ke paise (`amountPaise`) `BigInt` mein, kyunki Razorpay paise mein leta hai. Float kahin nahi.

**Migration safety:** pehle `pg_dump` backup, phir `prisma migrate dev --create-only`, SQL review, phir apply. Existing test suite dobara chalayenge.

---

## 5. Payment architecture

```
Student App ──POST /finance/online-payments/orders { feeAccountId, installmentIds? | amount }──▶ Backend
                                                                                   │
  1. JWT se student verify → feeAccount.studentId == me (warna 404)
  2. feeAccount row lock → amount ≤ balance, server khud EMI amount nikalta hai
  3. branchId = feeAccount.branchId (DB se, client se nahi)
  4. gateway account = active PaymentGatewayAccount(branchId, env)
     → nahi mila to 409 PAYMENT_GATEWAY_NOT_CONFIGURED
  5. Payment(pending, mode=online) + GatewayOrder → Razorpay Orders API (branch ke keys se)
  ◀── { orderId, keyId (public), amount, currency, name, prefill } ─────────────────┘
Student App ──Razorpay Checkout (UPI/card/netbanking, Razorpay ka SDK)──▶ Razorpay
Student App ──POST /finance/online-payments/verify { orderId, paymentId, signature }──▶ Backend
  6. HMAC verify (timing-safe) + Razorpay se payment fetch (status=captured, amount match)
  7. Ek DB transaction: Payment → success, allocation, receipt number, balance update
Razorpay ──POST /finance/webhooks/razorpay/{gatewayAccountId}──▶ Backend
  8. Raw body HMAC (branch ka webhook secret) → gateway_events (event_id unique) → step 7 (idempotent)
Reconcile job (har 10 min, sirf pending > 15 min) → Razorpay se order fetch → paid/failed/expired
```

- **Idempotency:** step 7 `gatewayPaymentId` unique aur `Payment.status = pending` check ke saath row lock mein chalega. Verify, webhook aur reconcile teeno kisi bhi order mein aayein, payment ek hi baar allocate hogi.
- **Card number / CVV** ERP ko kabhi nahi milte. Checkout Razorpay ka hai.
- **Flutter:** `razorpay_flutter` (official) plugin. App ko sirf public `keyId` + `orderId` milte hain. APK size 30MB ke andar rehna chahiye, build ke baad check karenge.
- **Admin web:** koi secret browser mein nahi jaata. Secret field sirf write-only hai. Save ke baad `rzp_test_••••AB12` jaisa masked dikhega.
- **Encryption:** AES-256-GCM, key `PAYMENT_SECRETS_KEY` (32-byte base64) env se. `encKeyVersion` se rotation hoga: nayi key daalo, `npm run finance:rotate-keys` sab re-encrypt kar dega. Logger mein secret fields redact honge.
- **Verify connection:** "Test connection" button backend se Razorpay ki ek harmless read API call karta hai. Success par `verified` + `lastVerifiedAt`. Paise ka koi lena-dena nahi hota.
- **Test mode only:** dev mein `env=live` account activate karna block rahega (`NODE_ENV != production` → 403). Aapki explicit approval ke bina koi real payment ya refund nahi hoga.

---

## 6. API plan

Purane endpoints (`/fee-plans`, `/fee-accounts`, `/payments`, `/refunds`, `/expenses`, `/cash-closings`, `/reports/finance`, `/me/fees`) **waise hi rahenge** aur extend honge. Naye modules `/api/v1/finance/...` ke neeche aayenge.

| Method | Path | Kaun | Permission |
|---|---|---|---|
| GET/POST | `/finance/gateway-accounts` | SA (sab), BA (apni branch) | `finance.gateway.read` / `.manage` |
| PATCH | `/finance/gateway-accounts/:id` (keys rotate) | SA, BA | `finance.gateway.manage` |
| POST | `/finance/gateway-accounts/:id/verify` · `/activate` · `/disable` | SA, BA (activate live: sirf SA) | `finance.gateway.manage` |
| POST | `/finance/online-payments/orders` | Student | login + ownership |
| POST | `/finance/online-payments/verify` | Student | login + ownership |
| GET | `/finance/online-payments?status=pending` | SA, BA, Student (apne) | `payments.read` |
| POST | `/finance/webhooks/razorpay/:gatewayAccountId` | Public (signature) | rate-limited |
| POST | `/finance/online-payments/:id/reconcile` | SA, BA | `payments.read` |
| POST | `/payments/:id/corrections`, `/finance/corrections/:id/approve|reject` | BA → SA | `payments.correct.request` / `payments.void` |
| GET/POST | `/finance/coupons`, POST `/fee-accounts/:id/coupons` | SA, BA | `fees.coupons.manage` / `fees.discount.apply` |
| POST | `/fee-accounts/:id/late-fees` | SA, BA | `fees.latefee.apply` |
| POST | `/me/refund-requests`, GET `/me/refunds` | Student | login + ownership |
| POST | `/refunds/:id/process-gateway` | SA | `refunds.approve` (test mode only in dev) |
| GET | `/finance/receipts/verify?no=&code=` | Public | rate-limited, sirf status/amount/date |
| GET/POST/PATCH | `/finance/salaries`, `/:id/adjustments`, `/:id/mark-paid` | SA (BA sirf agar `salary.manage` diya ho) | `salary.read` / `.manage` |
| POST | `/expenses/:id/approve` · `/reject` · `/corrections` | SA | `expenses.approve` |
| GET | `/reports/finance` (extended: today/month/year, expenses, salary, net, online vs offline, `courseId`, `mode`, `status` filters) | SA, BA (apni branch) | `reports.finance` |

Sab endpoints Swagger mein documented honge, `class-validator` DTOs ke saath. Error messages English mein (`PAYMENT_GATEWAY_NOT_CONFIGURED`, `AMOUNT_EXCEEDS_BALANCE`, ...).

### Naye permissions
`finance.gateway.read`, `finance.gateway.manage`, `fees.coupons.manage`, `fees.latefee.apply`, `payments.correct.request`, `expenses.approve`. `fees.plans.manage` BA ko milega (D2), lekin sirf apni branch ke liye. **Trainer ko koi finance permission nahi milegi.**

---

## 7. UI plan (sab English)

**Branch Admin / Super Admin web**
- `Settings → Payment Gateway`: provider, integration type, Test/Live badge, Key ID (masked), secret (write-only), webhook URL (copy button), status, last verified, Test connection, Activate, Disable (confirm + reason).
- `Fees → Fee structures`: branch filter, components, installments, effective dates, history (versions).
- `Fees → [account]`: Record offline payment (pehle se hai), Apply coupon, Add late fee, Request correction, Refund.
- `Coupons`, `Salaries`, `Expenses` (approval tab), `Finance` dashboard (naye cards + filters). BA ko apni branch ka dashboard aur gateway status card dikhega.

**Student app**
- `My Fees` (pehle se hai) + **Pay Fees** (installment chuno ya custom amount, jo balance tak ho) → Razorpay Checkout → result screen.
- `Pending payments` (order bana tha par confirm nahi hua; "Check status" button), `Payment details`, `Receipts`, `Refund status` + Request refund.
- Branch ka gateway configured nahi hai to "Online payment is not available for your branch. Please pay at the branch office." dikhega.

---

## 8. Implementation order (har module ke baad tests + aapko update)

1. **M1** Migration + encryption service + gateway accounts API + settings UI
2. **M2** Online payments: order, verify, webhook, reconcile (backend + e2e tests, Razorpay calls mocked)
3. **M3** Student app Pay Fees + pending + payment details
4. **M4** Branch fee structures, components, effective dates, late fee
5. **M5** Coupons / scholarships / referral discounts
6. **M6** Payment corrections + refunds (student request + gateway refund)
7. **M7** Receipt upgrades + public verification
8. **M8** Expenses approval + correction
9. **M9** Salaries
10. **M10** Dashboards (SA consolidated + BA branch)
11. **M11** Docs (README, architecture, payment flow, routing, onboarding guide, env, API, migration, testing, security checklist, local dev)

**Tests** (Jest e2e, real Postgres test DB, Razorpay HTTP mock): fee/installment/partial calc, duplicate payment, invalid signature, webhook retry/duplicate, verify+webhook race, refund flow, receipt numbering concurrency, branch/tenant isolation, student ownership, trainer denied, **Delhi student → Delhi account, Jaipur student → Jaipur account**, client-supplied branchId ignored. Razorpay test mode ke saath ek manual end-to-end test bhi hoga, sirf aapki di hui test keys se.

**Phase 10/11 ka kuch nahi banega:** white-label app, alag package IDs, icons, AAB, Play Console.

---

## 9. Aapse decisions chahiye (approval se pehle)

| # | Sawaal | Mera suggestion |
|---|---|---|
| **D1** | Branches ek hi company ki hain ya franchise (alag owner/PAN)? Isse tay hota hai ki Option A, B ya C chalega | Abhi **Option A** (har branch ka apna Razorpay account). C baad mein |
| **D2** | Branch Admin ko apni branch ke fee structures banane do? Abhi sirf SA bana sakta hai | Haan, apni branch ke liye. Institute-wide plans sirf SA |
| **D3** | Online payment par student custom amount de sake, ya sirf poori installment? | Installment ya custom amount (min ₹100, max balance) |
| **D4** | Salary: Branch Admin ko access do ya sirf SA/accountant? | Sirf SA + accountant. BA ko optional permission |
| **D5** | Balance se zyada advance payment (credit) allow karein? | Nahi. Sirf balance tak |
| **D6** | Testing ke liye **Razorpay Test Mode keys** kam se kam 2 branches ki (ya ek test account, do branches mein) | Aap Razorpay dashboard se test keys bana ke doge. Main kabhi live keys use nahi karunga |

---

## Sources (official Razorpay docs)
- [Route overview](https://razorpay.com/docs/payments/route/?preferred-country=IN) · [Linked accounts](https://razorpay.com/docs/payments/route/linked-account/?preferred-country=IN) · [Transfer funds](https://razorpay.com/docs/payments/route/transfer-funds-to-linked-accounts/?preferred-country=IN) · [Settlement schedule](https://razorpay.com/docs/payments/route/schedule-settlement//?preferred-country=US) · [Route API](https://razorpay.com/docs/api/payments/route)
- [Partner OAuth](https://razorpay.com/docs/partners/platform/onboard-businesses/integrate-oauth) · [OAuth access](https://razorpay.com/docs/oauth/access/) · [Partner Auth](https://razorpay.com/docs/partners/aggregators/partner-auth/?preferred-country=US)
- [Validate webhooks](https://razorpay.com/docs/us/webhooks/validate-test) · [Webhook best practices](https://razorpay.com/docs/webhooks/best-practices/?preferred-country=IN)
