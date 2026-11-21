# apps/admin-web — SyntaxWorld Admin Panel (Next.js + TypeScript + Tailwind)

Super Admin aur Branch Admin ka web dashboard. Sirf UI; saara business logic `apps/backend` mein.

Stack: Next.js 16 (App Router) · React 19 · Tailwind CSS 4 · TypeScript strict.

## Chalana
```powershell
cd C:\CoachingERP\syntaxworld
copy apps\admin-web\.env.example apps\admin-web\.env.local   # pehli baar
npm run backend:dev      # API: http://127.0.0.1:4000
npm run web:dev          # Panel: http://localhost:3001
```
Production build: `npm run web:build`, phir `npm run start -w apps/admin-web` (sirf 127.0.0.1).

## Security design (BFF)
- Browser kabhi seedha backend se baat nahi karta. Sab `/api/proxy/*` (Next server) se jaata hai.
- Access + refresh token **httpOnly, SameSite=Strict** cookies mein; browser JS unhe padh nahi sakta.
- CSRF: har POST/PATCH/DELETE par `x-csrf: 1` header + same-origin check, warna 403.
- Access token expire hone par proxy ek baar refresh karta hai. Ek saath kai requests aayein toh sab
  ek hi refresh share karti hain (backend ka refresh-reuse detection session band na kare).
- Login ke baad `next` sirf app ke andar ka path ho sakta hai (open redirect nahi).

## Screens (M5)
| Path | Kaam |
|---|---|
| `/login` | Institute + email/phone + password |
| `/dashboard` | Kul baaki, overdue, is hafte due, is mahine collection; overdue EMI list |
| `/students` | Search + list |
| `/students/new` | Admission → batch enroll → fee plan (EMI ban jaati hai); temporary password ek baar dikhta hai |
| `/fees`, `/fees/[id]` | Fee accounts (overdue filter), EMI schedule, **fees lena** (cash/UPI, Idempotency-Key), receipt PDF |
| `/payments` | Din/mode filter, kul collection, receipts |

Menu permissions (`/auth/me`) ke hisaab se dikhta hai; trainer/student ko panel mana hai.

## Folder
```
src/app/(auth)/login · src/app/(dashboard)/* · src/app/api/{auth,proxy}
src/components/ui     Button, Input, Select, Card, StatCard, StatusChip, Money, Table, Pager
src/lib               session (server), api client, format (₹), types, use-load
src/styles            Tailwind tokens = SyntaxWorld design system
```

## Baaki (agle milestones)
Batches/courses/staff/branches screens, refunds/void/cash-closing UI, discounts, reports;
OpenAPI se generated API types.
