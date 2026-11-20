# 13 · Phase 3 Implementation Roadmap

Har milestone: chhote steps, har step ke baad test, aur milestone poora hone par Git commit. Ek milestone ke done hone ke baad hi agla shuru hoga.

| # | Milestone | Kya banega | Done tab maana jayega jab |
|---|---|---|---|
| M0 | Foundation | PostgreSQL localhost-only, `syntaxworld_dev` DB + app role; NestJS scaffold; Prisma 7.10.1 + adapter-pg; first `migrate dev`; raw SQL (triggers, CHECKs); seed (roles, permissions, demo institute) | 60 tables bani hon, triggers payment update ko rokein (test), `/health` 200 de |
| M1 | Auth & RBAC | login, refresh rotation, logout, `/auth/me`, AccessContext, permission guard, audit interceptor, error filter, throttler, Swagger | Unit + e2e tests: reuse detection, lockout, 403/404 scope tests |
| M2 | Organisation | branches, staff (BA/TR), roles assign, institute settings | SA saari branches, BA sirf apni (tests) |
| M3 | Academic | students (Student ID counter), courses, modules, batches, trainer assignment, enrollments | Do parallel admissions par bhi ID duplicate na ho (concurrency test) |
| M4 | **Fees & Payments** | fee plans, fee accounts + EMI copy, discounts (limit + approval), cash/UPI payment transaction, receipts (PDF), void, refunds, cash closing, dues API | Money tests: allocation order, partial payment, idempotency, void, balance kabhi negative na ho |
| M5 | Admin web shell | Next.js scaffold, Tailwind tokens, login, layout, dashboard, students, fees & EMI, collect fee | Branch Admin browser se admission + fee collect + receipt kar sake |
| M6 | Mobile app shell | Flutter feature-first scaffold, theme, login, secure storage, Dio refresh, Student Home + Fees | Physical phone (USB `adb reverse`) par student apni fees/EMI dekhe |
| M7 | Attendance | student sessions, staff geofence check-in, devices, corrections, leave, holidays | Phone par check-in; 100 m bahar se `OUTSIDE_GEOFENCE`; mock flag → suspicious |
| M8 | LMS | file upload (validation), local storage driver, materials, video stream (range), progress, lectures | Non-enrolled student ko video na mile (test) |
| M9 | Assessments | tests/quiz engine, attempts, auto-save, server scoring, assignments | Sahi jawab submit se pehle API response mein na hon (test) |
| M10 | Communication & Reports | announcements, notifications, dashboards, finance + academic reports, CSV | SA branch-wise + combined revenue report |
| M11 | Hardening | backup script + restore test, security checklist poori, performance indexes review, `npm audit` | `docs/12` ke saare items ✅ |

## Sabse pehle (M0 ke pehle din)
1. PostgreSQL ko `listen_addresses = 'localhost'` karna (admin permission, aapki confirmation ke saath)
2. DB aur app user banana (password aap khud `.env` mein daalenge, mujhe kabhi nahi batana)
3. Git email final karna (abhi temporary hai), aur agar GitHub use karna hai toh private repo banana
4. Physical phone connect karke Phase 1 ka bacha hua Android test poora karna

## Baad ke liye (Phase 3 scope se bahar)
Online payment gateway (signed webhooks), Parent app, SMS/OTP, PostgreSQL RLS layer, production hosting, SaaS onboarding for multiple institutes.
