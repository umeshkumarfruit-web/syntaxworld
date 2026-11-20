# 11 · Local Development Setup Guide

## Is PC par kya chalega
| Service | Address | Kaun use karega |
|---|---|---|
| PostgreSQL 18 | `localhost:5432` (**sirf localhost**) | Sirf backend |
| NestJS API | `0.0.0.0:3000` → `http://localhost:3000/api/v1` | App + admin web |
| Next.js admin | `http://localhost:3001` | Browser |
| Flutter web (test) | Chrome | Developer |

**Database ko phone ya Wi-Fi par kabhi expose nahi karna.** Phone sirf API (port 3000) se baat karega.

## Environment files (kabhi commit nahi)
`apps/backend/.env` (template: `.env.example`, jo commit hogi)
```
NODE_ENV=development
PORT=3000
DATABASE_URL=postgresql://syntaxworld_app:<password>@localhost:5432/syntaxworld_dev
JWT_ACCESS_SECRET=<openssl rand -base64 48>
JWT_REFRESH_SECRET=<alag random>
CORS_ORIGINS=http://localhost:3001
STORAGE_DRIVER=local
STORAGE_LOCAL_DIR=../../storage
```
Flutter: `--dart-define=API_BASE_URL=...` (secret nahi, sirf URL) · Next.js: `NEXT_PUBLIC_API_BASE_URL`

## Phone se API kaise chalayein
**Phone ka "localhost" phone khud hota hai, PC nahi.** Isliye do tareeke hain:

### A. USB (recommended, Wi-Fi ki zaroorat nahi)
```powershell
adb reverse tcp:3000 tcp:3000
```
Ab phone par `http://localhost:3000` PC ke backend tak pahunchta hai. Har baar cable dobara lagane ke baad yeh command chalani padegi.

### B. Same Wi-Fi
1. PC ka LAN IP nikalein: `ipconfig` → "IPv4 Address", jaise `192.168.1.5`
2. App: `API_BASE_URL=http://192.168.1.5:3000/api/v1`
3. Windows Firewall mein **sirf port 3000, sirf Private network** ke liye allow karein (port 5432 kabhi nahi)
4. Android release build HTTP block karta hai. Dev build mein sirf LAN IP ke liye cleartext allow hoga (network security config), production mein HTTPS.

## PostgreSQL ko localhost tak band karna (Phase 3 start)
Abhi PostgreSQL `0.0.0.0:5432` par sun raha hai. `postgresql.conf` mein `listen_addresses = 'localhost'` karke service restart karni hai. Yeh admin permission wala kaam hai, isliye user ki confirmation ke baad hi hoga.

## 8 GB RAM tips
Emulator nahi, physical phone use karein. Android Studio sirf zaroorat par kholein. Gradle daemons band karne ke liye `gradlew --stop`. Ek waqt mein backend + admin web + phone kaafi hai.

## Avast note
Avast HTTPS scanning ki wajah se Java truststore `C:\src\java-truststore\cacerts` use hota hai (`JAVA_TOOL_OPTIONS`). Agar Node/npm mein bhi SSL error aaye, toh pehle Avast exception check karein.
