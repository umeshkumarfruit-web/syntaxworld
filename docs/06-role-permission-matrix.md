# 06 · Role & Permission Matrix

Roles: **Super Admin (SA)**, **Branch Admin (BA)**, **Trainer (TR)**, **Student (ST)**, Parent (future).
Accountant aur Receptionist roles **nahi** hain. Unka kaam Branch Admin karta hai (Super Admin bhi kar sakta hai).

Scope: **A** = saari branches · **B** = apni branch · **O** = sirf apna/assigned · ❌ = nahi

| Kaam | SA | BA | TR | ST |
|---|---|---|---|---|
| Institute settings, roles & permissions | A | ❌ | ❌ | ❌ |
| Branches create/edit | A | view B | ❌ | ❌ |
| Staff manage | A | B (sirf trainers) | ❌ | ❌ |
| Student admission/edit | A | B | view O | O (profile) |
| Courses catalog | A | view | view | view + purchase |
| Batches + trainer assign | A | B | view O | view O |
| Cash/UPI fees collect | A | B | ❌ | ❌ |
| EMI set / reschedule | A | B | ❌ | ❌ |
| Pending fees / due EMI list | A | B | ❌ | O |
| Discount | A (koi bhi) | B (≤ 20% default) | ❌ | ❌ |
| Refund | A | sirf request | ❌ | ❌ |
| Payment void | A (reason ke saath) | ❌ | ❌ | ❌ |
| Receipts | A | B | ❌ | O |
| Expenses, salary | A | B | view O (apni salary) | ❌ |
| Student attendance | A | B | O | view O |
| Apni attendance (geofence) | ❌ | B | B | ❌ |
| Attendance correction, leave approve | A | B (audited) | sirf apply | ❌ |
| Lectures / materials | A | B | O (upload) | O (enrolled) |
| Tests / quiz | A | B | O (create) | O (attempt) |
| Announcements | A | B | O (apna batch) | view |
| Reports | A | B | O | ❌ |
| Audit logs | A | view B | ❌ | ❌ |

## Niyam
1. Code hamesha **permission** check karta hai (`fees.collect`), role ka naam nahi. Isliye future mein naya role (jaise Accountant) banane ke liye code nahi badalna padega.
2. Koi bhi user khud ko role ya permission nahi de sakta. Institute ka aakhri Super Admin hataya nahi ja sakta.
3. Discount limit `institute_settings.branch_admin_max_discount_pct` se aati hai. Limit se zyada discount `pending_approval` mein jayega.
4. Har cash payment par `collected_by` zaroori hai, aur roz ka cash closing hoga.
5. Branch Admin apni leave khud approve nahi kar sakta.
