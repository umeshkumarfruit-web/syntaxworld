# Phase 9 · M3: Student app — Pay Fees

Student app (v0.7.0) mein ab fees online bhari ja sakti hain. Ye M2 backend use karta hai.

## Student ko kya dikhta hai (sab English)

- **Fees and payments** screen par har fee account ke card mein **Pay online** button. Ye sirf tab dikhta hai jab backend `onlinePaymentAvailable: true` bhejta hai, yaani branch ka Razorpay account active ho aur fees baaki ho.
- Branch par online payment band ho to button nahi dikhta. Neeche likha aata hai: *"Online payment is not available for your branch yet."*
- **Pay fees** screen par teen options hain: *Next installment*, *Full pending amount*, aur *Other amount* (min ₹100, max pending). Ye wahi niyam hain jo server lagata hai, phir bhi server dobara check karta hai.
- **Pay** dabane par server order banata hai, Razorpay Checkout khulta hai (UPI, card, netbanking), aur success ke baad app server se verify karwata hai. Uske baad result dikhta hai:
  - *Payment successful*: amount aur receipt number
  - *Confirming your payment*: "Check status" button
  - *Payment failed* / *Payment cancelled*
  - *Payment received, under review* (`needs_review`)
- **Pending online payments** section mein waiting, failed aur under-review attempts dikhte hain, har ek ke saath "Check status" button.
- Payment history mein online payment ka reference (Razorpay payment id) dikhta hai, aur receipt PDF pehle jaisa download hota hai.

## Suraksha

- App ko sirf public `keyId` + `orderId` milta hai. Koi secret app mein nahi hai.
- App khud "paid" tay nahi karta. Checkout ka success sirf server ko verify ke liye bheja jaata hai.
- Card ya UPI details Razorpay ke page par hi rehti hain.

## Code

| File | Kaam |
|---|---|
| `lib/features/student_fees/data/checkout_launcher.dart` | `razorpay_flutter` wrapper (tests mein fake) |
| `lib/features/student_fees/data/fees_repository.dart` | `createOrder`, `verify`, `checkStatus`, `recentOnlineOrders` |
| `lib/features/student_fees/presentation/pay_fees_screen.dart` | Route `/fees/pay/:id` |
| `lib/features/student_fees/presentation/fees_screen.dart` | Pay online button + Pending online payments |
| Backend `GET /me/fees` | Har account par `onlinePaymentAvailable`, aur payments mein `gatewayPaymentId` |

Nayi dependency: `razorpay_flutter` ^1.4.7 (Razorpay ka official plugin).

## Tests

```powershell
cd C:\CoachingERP\syntaxworld\apps\mobile
flutter analyze        # 0 issues
flutter test           # 54 tests (online_payment_test.dart: amount rules, checkout options, pay flow, cancel, branch band)
```

## Manual test (Razorpay test keys aane par)

1. Branch ka test account active karo (M1).
2. `flutter build apk --debug -t lib/main_dev.dart`, phone par `adb reverse tcp:4000 tcp:4000`.
3. Student login → Fees → **Pay online** → Razorpay test page par UPI `success@razorpay` use karo (fail check karne ke liye `failure@razorpay`).
4. Fees screen par balance kam hona chahiye aur receipt aani chahiye.
