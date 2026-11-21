# P4-03a · Fees: plans, EMI, discounts

Saari amounts **rupaye (INR)** mein, 2 decimal tak (paise), API mein string: `"24000.00"`. Hisaab hamesha Decimal mein hota hai, JS number mein kabhi nahi.

## Endpoints (`/api/v1`)
| Method | Path | Kaun | Permission | Note |
|---|---|---|---|---|
| GET | `/fee-plans` | SA, BA | `fees.plans.read` | `?courseId&isActive&q` |
| GET | `/fee-plans/{id}` | SA, BA | `fees.plans.read` | |
| POST | `/fee-plans` | SA | `fees.plans.manage` | `{ courseId, name, totalAmount, installments: [{ seq, dueAfterDays, amount }] }` |
| PATCH | `/fee-plans/{id}` | SA | `fees.plans.manage` | name / isActive, ya `totalAmount + installments` saath mein. Purane students par asar nahi |
| POST | `/enrollments` | SA, BA | `enrollments.create` | Naya: `feePlanId?`, `discount?` → enrollment + fee account + EMI ek transaction mein |
| POST | `/enrollments/{id}/fee-account` | SA, BA | `fees.reschedule` | Purane enrollment ko plan se jodna. `{ feePlanId, scheduleFrom? }` (default: enrolledOn) |
| GET | `/fee-accounts` | SA, BA, ST | `fees.read` | `?branchId&batchId&studentId&status&overdue=true&q`. `nextDue`, `overdueCount` ke saath. Student ko sirf apne |
| GET | `/fee-accounts/{id}` | SA, BA, ST | `fees.read` | EMI schedule, discounts, payments |
| POST | `/fee-accounts/{id}/discounts` | SA, BA | `fees.discount.apply` | `{ kind: percent|flat, value, reason, requestApproval? }` |
| GET | `/discounts` | SA, BA | `fees.discount.apply` | `?status=pending&branchId` |
| POST | `/discounts/{id}/approve` | SA | `fees.discount.approve` | |
| POST | `/discounts/{id}/reject` | SA | `fees.discount.approve` | `{ reason }` zaroori |
| PATCH | `/fee-installments/{id}` | SA, BA | `fees.reschedule` | `{ dueDate, reason }`. Sirf aage ki date |
| GET | `/fees/dues` | SA, BA | `fees.read` | `?window=today|week|month|overdue&branchId&q`. Student ka phone, kitne din overdue |
| GET | `/fees/summary` | SA, BA | `fees.read` | Kul baaki, overdue, is hafte due, is mahine collection |
| GET | `/students/{id}/fees` | SA, BA | `fees.read` | Student ke saare fee accounts |
| GET | `/me/fees` | Student | login | Meri fees + EMI + kul baaki |

## Niyam
- **EMI copy:** enrollment ke waqt plan ka template student ke `fee_installments` mein copy hota hai (due date = start date + `dueAfterDays`). Plan baad mein badle toh purane students ka schedule nahi badalta.
- **Plan course se match:** plan usi course ka hona chahiye jo batch mein hai, warna `422 FEE_PLAN_COURSE_MISMATCH`. Koi bhi step fail ho toh poora enrollment rollback.
- **Discount limit:** `fees.discount.approve` wala (SA) koi bhi discount de sakta hai. Baaki (BA) ka **kul** discount `institute_settings.branch_admin_max_discount_pct` (default 20%) tak turant approved. Usse zyada par `422 DISCOUNT_LIMIT_EXCEEDED`, ya `requestApproval: true` bhejne par `pending` (SA approve/reject karega). Ek account par ek waqt mein ek hi pending discount.
- **Discount kahan se katta hai:** aakhri EMI se pichhe ki taraf. Jo EMI pehle due hain woh waise hi rehti hain. EMI 0 ho jaaye toh `waived`.
- **Discount kabhi baaki fees se zyada nahi** (`DISCOUNT_EXCEEDS_BALANCE`), percent 100 se zyada nahi. Approve ke waqt balance dobara check hota hai.
- **Overdue:** date nikal gayi aur paisa baaki hai toh API `overdue` dikhati hai. Iske liye koi cron job nahi chahiye.
- **Reschedule:** sirf aage, paid/waived EMI nahi. Reason audit log mein jaata hai.
- **Audit:** `fee_plan.created/updated/amount_changed`, `fee_account.created`, `discount.applied/requested/approved/rejected`, `fee_installment.rescheduled`.

## Database guards (migration `20261121100000_fee_account_checks`)
- `net = gross - discount`, `balance = net - paid`, koi amount negative nahi
- Fee plan total > 0, EMI amount > 0
- Ek account par sirf ek pending discount (partial unique index)

## Tests
`test/fees.e2e-spec.ts`: 9 tests. Plan validation, EMI copy, rollback, discount limit/approval, ek saath 3 requests par sirf 1 pending, purane enrollment ko plan, overdue/dues/summary, reschedule, student/tenant/branch isolation, DB CHECK.

## Step 3b (ho gaya) - dekhein `03b-payments-refunds-cash.md`
Payment lena (cash/UPI, `Idempotency-Key`), EMI allocation (purani EMI pehle), receipt number, void, refund, cash closing. Discounts par `Idempotency-Key` abhi nahi hai; duplicate se bachav row lock aur "ek pending" niyam se hota hai.
