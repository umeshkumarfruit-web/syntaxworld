# 02 · Technology Stack

Versions jo is PC par **verified** hain (20 Nov 2026). Jo packages abhi install nahi hue, unke exact versions scaffold karte waqt pin honge. Sirf stable versions lenge (RC/beta nahi), jo kam se kam 2 hafte purane hon.

| Layer | Technology | Version | Status |
|---|---|---|---|
| Mobile | Flutter / Dart | 3.50.1 / 3.14.0 | ✅ installed |
| Mobile libs | Riverpod, GoRouter, Dio, flutter_secure_storage, intl | pin at scaffold | Phase 3 |
| Android | Android SDK Platform 37, Build-Tools 37.0.0, Platform-Tools 37.0.3, NDK 28.2, JDK 25 (Android Studio bundled) | — | ✅ installed |
| Web admin | Next.js (App Router) + React + TypeScript + Tailwind CSS | pin at scaffold | Phase 3 |
| Backend runtime | Node.js LTS / npm | 22.18.0 / 10.9.3 | ✅ installed |
| Backend | NestJS + class-validator + @nestjs/swagger + @nestjs/throttler | pin at scaffold | Phase 3 |
| Auth | argon2 (Argon2id), JWT (access 15 min, refresh 30 din rotating) | — | Phase 3 |
| ORM | Prisma + @prisma/adapter-pg | **7.10.1** (npm `latest` = 8.0 RC, use nahi karna) | ✅ schema validated |
| Database | PostgreSQL | 18.3 | ✅ running (port 5432) |
| VCS | Git | 2.51.0 | ✅ |
| Editor | VS Code + Flutter, Dart, Error Lens, GitLens | 1.147 | ✅ |

## Jaanbujh kar NAHI (initial version)
Firebase Firestore, MongoDB, Redis, Kubernetes, microservices, Docker (RAM bachane ke liye), aur koi bhi paid service.
Push notifications ke liye FCM ka free tier sirf delivery ke liye use hoga, database ke liye nahi.

## Is PC ki khaas baat
Avast HTTPS scanning ki wajah se Java ke liye custom truststore `C:\src\java-truststore\cacerts` use hota hai (user env `JAVA_TOOL_OPTIONS`). Avast update hone par uska root certificate badle toh Android build mein SSL error aa sakta hai. Tab truststore dobara banana padega.
