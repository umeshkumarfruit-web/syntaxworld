# P3-04 · Environment Variables

Saari settings `src/config/env.ts` mein **zod** se validate hoti hain. Koi setting galat ho to app start hi nahi hoti. Error message mein sirf setting ka **naam** aata hai, value kabhi nahi.

| Variable | Default | Matlab |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `test` / `production` |
| `HOST` | `127.0.0.1` | Sirf is PC se access. Wi-Fi phone test ke liye `0.0.0.0` (firewall: sirf Private) |
| `PORT` | `4000` | API port |
| `DATABASE_URL` | - (zaroori) | `postgresql://syntax_world_app:<password>@localhost:5432/syntax_world_erp?schema=public` |
| `JWT_ACCESS_SECRET` | - (zaroori) | Kam se kam 32 characters, random |
| `JWT_REFRESH_SECRET` | - (zaroori) | Kam se kam 32 characters. **Access secret se alag hona zaroori** (warna app start nahi hogi) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Access token ki umar |
| `JWT_REFRESH_EXPIRES_IN` | `30d` | Refresh token / session ki umar |
| `CORS_ORIGINS` | khaali | Comma list, jaise `http://localhost:3001` (admin web). Khaali = koi browser origin nahi |
| `SWAGGER_ENABLED` | `false` | `true` = `/api/v1/docs`. Production mein `true` hone par bhi band rehta hai |
| `THROTTLE_DEFAULT_LIMIT` | `120` | Har IP ke liye general API limit, per minute. Login, register aur reset ki sakht limits code mein fixed hain |
| `STORAGE_DRIVER` | `local` | Abhi sirf `local` |
| `STORAGE_LOCAL_DIR` | `../../storage` | Repo root ka `storage/` (git ignored). Tests `../../storage/test-run` use karte hain |
| `UPLOAD_MAX_MB` | `10` | Upload ki size limit (1-50) |
| `MESSAGE_DRIVER` | `none` | `none` = SMS/email nahi bhejta. `dev-outbox` = `storage/dev-outbox/messages.jsonl` mein likhta hai (sirf dev; **production mein app start nahi hogi**) |

## Files
| File | Git mein? | Kya |
|---|---|---|
| `apps/backend/.env.example` | ✅ haan | Sirf naam aur placeholder (`<password>`), koi asli value nahi |
| `apps/backend/.env` | ❌ kabhi nahi | Development ki asli values (scripts se bani) |
| `apps/backend/.env.test` | ❌ kabhi nahi | Test DB + `THROTTLE_DEFAULT_LIMIT=5000` + `MESSAGE_DRIVER=none` |

## Rules
- `.env` ko kabhi chat, screenshot ya commit mein mat daalein. `.gitignore` mein `.env` aur `.env.*` dono hain, sirf `!.env.example` allowed hai.
- Secret badalna ho (rotate): naya random value daalein aur API restart karein. `JWT_REFRESH_SECRET` badalne par saare users logout ho jaayenge, kyunki purane refresh hashes match nahi honge. Yeh expected hai.
- Production ke liye alag secrets banenge; development waale kabhi reuse nahi honge.
