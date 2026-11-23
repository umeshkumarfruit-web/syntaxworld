# Phase 9 M3b: Online admission (buy a batch in the app)

Student app se batch kharido, **poori fees** online (UPI/card), payment capture hote hi batch mein enrollment. Admin ka manual kaam nahi.

## Admin setup (Branch Admin / Super Admin)
1. Branch ka payment gateway **active** ho (Settings → Payment gateway).
2. Batch ke course ka **active fee plan** ho (Fees).
3. Batch → Edit → **Online admission** tick karo, aur **Price (fee plan)** chuno. Plan ka poora total charge hota hai (EMI plan ho toh bhi poora).

Rules (API + DB dono check karte hain):
- Plan ke bina switch ON nahi hota (`ONLINE_FEE_PLAN_REQUIRED`, DB CHECK `batches_online_admission_needs_plan`).
- Plan isi batch ke kisi course ka ho (`FEE_PLAN_COURSE_MISMATCH`) aur active ho.

## Student app
Course detail → batch card par **Buy now ₹X** dikhta hai jab: switch ON, plan active, seat bachi, student enrolled nahi, aur branch par gateway active. Pay → Razorpay Checkout → server verify → "You are enrolled".

## Flow (backend)
- `POST /finance/online-payments/batch-orders {batchId}` → GatewayOrder `purpose=batch_purchase` (batchId, feePlanId; feeAccountId = null). Payment se pehle koi enrollment nahi.
- Capture (verify / webhook / reconcile, sab `applyCaptured`): order lock → batch lock → seat/enrolled check → enrollment (`source=online`) + fee account → Payment + receipt → order `paid`, `feeAccountId` set. Sab ek transaction mein, idempotent.
- Capture ke waqt niyam toota (seat beech mein bhar gayi, batch band, already enrolled): sab rollback, order **needs_review** — staff refund/adjust karta hai. Over-capacity enrollment kabhi nahi.

## Tests
`apps/backend/test/phase9-admission.e2e-spec.ts` (6), `apps/mobile/test/batch_purchase_test.dart` (2). App v0.8.0+8.
