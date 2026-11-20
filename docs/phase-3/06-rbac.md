# P3-06 · RBAC (Roles & Permissions)

Matrix: [docs/06-role-permission-matrix.md](../06-role-permission-matrix.md). Phase 2 wala matrix aur fee system **bina badlav ke** rakha gaya hai (owner ka faisla).

## Kahan se aata hai
- **Ek hi source:** `apps/backend/src/access/permission-catalog.ts`. Isme 81 permissions hain, aur har permission ke saath likha hai ki kaun se roles use paate hain.
- Seed (`prisma/seed.ts`) aur tests (`createWorld`) isi catalog ko DB mein sync karte hain.
- `permission-catalog.spec.ts` matrix ke niyam lock karta hai. Jaise: student ke paas koi `*.manage` nahi, sirf Super Admin `salary.manage`, waghera.

| Role | Permissions | Branch scope |
|---|---|---|
| `super_admin` | 79 | `user_roles.branch_id = null`, yani saari branches |
| `branch_admin` | 64 | Sirf jis branch ka role mila hai |
| `trainer` | 28 | Sirf apni branch |
| `student` | 10 | Apna data |

## Har request par kya hota hai
Global guards is order mein chalte hain:
1. **`SwThrottlerGuard`**: rate limit
2. **`JwtAuthGuard`**: access token verify karta hai, session zinda hai ya nahi check karta hai, phir DB se **`AccessContext`** banata hai: `{userId, instituteId, sessionId, roles, permissions, branchScope}`
3. **`PermissionsGuard`**: route par likhi permissions check karta hai

Roles aur permissions **har request par DB se** aate hain, token se nahi. Isliye role hatate hi agli request se asar ho jaata hai. Block ya delete hui branch wala role bhi gina nahi jaata.

## Route par likhna zaroori hai (default deny)
| Decorator | Matlab |
|---|---|
| `@Public()` | Bina login (login, register, health) |
| `@RequirePermissions('a','b')` | Login + **saari** listed permissions |
| `@AnyAuthenticated()` | Koi bhi logged-in user (apna profile, logout) |
| *(kuch nahi)* | **403**. Bhool se khula route nahi bachta (test se verify kiya hai) |

## Role assign karne ke niyam
- Sirf `roles.assign` wale (Super Admin) role de ya hata sakte hain.
- **Koi bhi khud ko role nahi de sakta**, Super Admin bhi nahi.
- `super_admin` role ke saath `branchId` null hona chahiye. Baaki roles ke liye branch zaroori hai, aur woh branch apne institute ki aur apne scope mein honi chahiye.
- `student` role sirf admission ya register se milta hai, manually assign nahi hota.
- **Aakhri active Super Admin** ka role nahi hat sakta, aur use block bhi nahi kiya ja sakta. Iske liye serializable transaction use hota hai, taaki do admin ek saath ek-doosre ko na hata dein.
- Branch Admin sirf **Trainer** bana aur manage kar sakta hai, aur sirf apni branch mein. Salary set ya badalna sirf `salary.manage` (Super Admin) kar sakta hai. Salary dekhna `salary.read` wale ko hi dikhta hai.
- Login ke waqt client ka bheja `roles` field hi reject ho jaata hai (400), kyunki DTO whitelist mein woh nahi hai.

## Custom roles (future)
DB mein `roles.institute_id` (tenant ke apne roles) ki jagah pehle se hai. `GET /roles` system aur tenant roles dono dikhata hai. Custom role banane ka API (`POST /roles`, `PUT /roles/:id/permissions`) design mein hai, lekin Phase 3 mein nahi bana.
