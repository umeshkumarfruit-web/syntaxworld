# Phase 8 LMS: local development guide (PowerShell)

> Explanations are in simple Hinglish for the team. The **app itself stays 100% English**.
> PC has about 8 GB RAM, so run only what you need (API + emulator, or API + admin web, not everything at once).

## 1. Database update (one time)

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npx prisma migrate deploy
npx prisma db seed
npx prisma generate
```
- `migrate deploy`: sirf naye LMS tables/columns add karta hai. Purana data delete **nahi** hota. Kabhi bhi `migrate reset` mat chalana, woh poora DB uda deta hai.
- `db seed`: naye permissions (lessons, questions, certificates, LMS reports) roles mein add karta hai. Isko dobara chalana safe hai.
- `generate`: Prisma client ko naye models ke saath update karta hai.

## 2. Settings (`apps/backend/.env`)

```
UPLOAD_MAX_MB=10            # PDF/DOCX/image ki max size
VIDEO_UPLOAD_MAX_MB=100     # MP4 video ki max size (200 se zyada allowed nahi)
MEDIA_URL_TTL_SEC=3600      # video/PDF ka signed link kitni der valid rahega (seconds)
```
Ye na likho toh default values chalengi.

## 3. API start karo

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npm run build
npm run start:prod
```
Browser mein `http://127.0.0.1:4000/api/v1/health` kholo. `ok` aana chahiye. Swagger: `http://127.0.0.1:4000/api/v1/docs`.

## 4. Mobile app (emulator)

```powershell
cd C:\CoachingERP\syntaxworld\apps\mobile
flutter pub get
flutter run -t lib/main_dev.dart "--dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1" "--dart-define=INSTITUTE_SLUG=<your-institute-slug>"
```
- `--dart-define` values ko quotes mein hi rakho, warna PowerShell unhe tod deta hai.
- Real phone USB se lagaya hai toh pehle `adb reverse tcp:4000 tcp:4000` chalao aur URL `http://127.0.0.1:4000/api/v1` do.
- Video upload/download ke liye bhi same API URL use hota hai. Phone kabhi seedha database ya storage se baat nahi karta.

## 5. Admin web (reports dekhne ke liye)

```powershell
cd C:\CoachingERP\syntaxworld\apps\admin-web
npm run dev
```
`http://localhost:3001/learning`: Super Admin ko saari branches dikhti hain, Branch Admin ko sirf apni.

## 6. Tests chalao

```powershell
cd C:\CoachingERP\syntaxworld\apps\backend
npm run typecheck; npm run lint
npm test -- src/lms                               # unit tests (scoring, completion)
$env:DOTENV_CONFIG_PATH=".env.test"; npm run test:e2e -- test/phase8-lms.e2e-spec.ts
Remove-Item Env:DOTENV_CONFIG_PATH

cd ..\mobile
flutter analyze
flutter test
```
- e2e tests **test database** (`.env.test`) par chalte hain, dev DB ko touch nahi karte.
- `english_only_test` check karta hai ki app mein koi Hindi/Devanagari/Hinglish text na ho.

## 7. Quick manual check (5 minute)
1. Trainer login → Learning → course → batch → module add karo → video lesson add karke publish karo.
2. Question bank → 2 MCQ banao → New test → questions select → Publish.
3. Student login → Learning → course kholo → video dekho (wapas aao toh wahi se resume hona chahiye).
4. Tests → test start karo → app band karke kholo → timer server ke hisaab se chalta rahega.
5. Submit → result dekho → saare lessons + test complete hone par **Get certificate** → PDF share.

## Common problems

| Problem | Solution |
|---|---|
| Video nahi chal raha | API chal rahi hai? Link 1 ghante baad expire hota hai, lesson dobara kholo |
| `FILE_TOO_LARGE` | `.env` mein `VIDEO_UPLOAD_MAX_MB` badhao (max 200), API restart karo |
| Trainer ko course nahi dikhta | Admin panel mein trainer ka batch assignment active hai ya nahi check karo |
| 403 on LMS screens | `npx prisma db seed` chalana bhool gaye (naye permissions) |
