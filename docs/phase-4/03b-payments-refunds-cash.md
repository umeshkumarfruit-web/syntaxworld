# Phase 4 Step 3b: Payments, receipts, refunds, cash closing

## API
| Method | Path | Permission | Kaam |
|---|---|---|---|
| POST | `/payments` | `fees.collect` | Cash/UPI fees. `Idempotency-Key` header zaroori; same key + same body = wahi payment (200, `Idempotent-Replayed: true`), alag body = 409 `IDEMPOTENCY_KEY_REUSED` |
| GET | `/payments` | `payments.read` | `?branchId&mode&status&collectedBy&studentId&feeAccountId&from&to` (institute timezone ke din). `totals.collected` |
| GET | `/payments/:id` | `payments.read` | Allocations + refunds |
| GET | `/payments/:id/receipt.pdf` | `receipts.read` | A5 PDF, har baar data se |
| POST | `/payments/:id/void` | `payments.void` (SA) | `{reason}`. EMI/balance wapas |
| POST | `/payments/:id/refunds` | `refunds.request` | `{amount, reason}` |
| GET | `/refunds`, `/refunds/:id` | `refunds.request` | `?branchId&status` |
| POST | `/refunds/:id/approve` · `/reject` · `/mark-paid` | `refunds.approve` (SA) | requested -> approved -> paid; reject `{reason}` |
| GET | `/cash-closings/expected` | `cash.read` | `?branchId&businessDate` |
| GET / POST | `/cash-closings` | `cash.read` / `cash.close` | Din band: `{branchId, businessDate, countedCash, note}` |

## Niyam
- Payment fee account row lock ke andar: status `open`, amount <= balance (`AMOUNT_EXCEEDS_BALANCE`), sabse purani EMI pehle.
- Receipt no: `RCP-<branch>-<saal>-00001` (`branch_counters`, saal institute timezone ka).
- UPI: reference zaroori; ek UTR do baar nahi (`DUPLICATE_UPI_REFERENCE`, DB unique index bhi).
- Void: sirf `success`, refund wale payment par nahi (`PAYMENT_HAS_REFUND`), band cash din par nahi (`CASH_DAY_CLOSED`).
- Refund: ek payment par ek open refund (DB partial unique index). Refundable = payment - paid refunds. `mark-paid` par paisa aakhri EMI se pichhe ki taraf nikalta hai; enrollment active na ho toh account `refunded`.
- Cash closing: expected = us din ka cash success - us din paid cash refunds. Ek branch ek din ek baar (`CASH_ALREADY_CLOSED`); future date nahi. Band din par naya cash payment/void nahi.

## Tests
`test/payments.e2e-spec.ts` (6 tests).
