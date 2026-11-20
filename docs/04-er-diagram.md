# 04 · Database ER Diagram

Interactive diagram (9 modules, har module ka alag diagram): **SyntaxWorld ER Diagram**
→ https://claude.ai/artifact/8yxopvs9NwuD4Ru1YV3V6j (private link, owner hi khol sakta hai)

## Modules aur tables (60)
| # | Module | Tables |
|---|---|---|
| 1 | Institute | institutes, institute_settings, branches, branch_counters |
| 2 | Auth | users, roles, permissions, role_permissions, user_roles, devices, auth_sessions, refresh_tokens |
| 3 | People | student_profiles, student_guardians, student_documents, staff_profiles |
| 4 | Academic | courses, course_modules, batches, batch_courses, trainer_assignments, student_enrollments |
| 5 | Finance | fee_plans, fee_plan_installments, student_fee_accounts, fee_installments, discounts, payments, payment_allocations, receipts, refunds, gateway_events, cash_closings, expenses, salary_records |
| 6 | Attendance | attendance_sessions, student_attendance, staff_attendance, attendance_corrections, leave_requests, holidays |
| 7 | LMS | files, learning_materials, material_progress, lectures, assessments, questions, question_options, assessment_attempts, attempt_answers, assignments, assignment_submissions |
| 8 | Communication | announcements, notifications, notification_preferences, push_tokens |
| 9 | System | audit_logs, activity_logs, system_settings, platform_admins |

```mermaid
flowchart LR
  T[Institute] --> A[Auth]
  T --> P[People]
  A --> P
  P --> AC[Academic]
  AC --> F[Finance]
  P --> F
  AC --> AT[Attendance]
  AC --> L[LMS]
  T --> C[Communication]
  F --> S[Audit]
```

## Finance ka core (sabse sensitive)
```mermaid
erDiagram
  student_enrollments ||--|| student_fee_accounts : "billed in"
  student_fee_accounts ||--o{ fee_installments : "EMI schedule"
  student_fee_accounts ||--o{ discounts : "gets"
  student_fee_accounts ||--o{ payments : "paid by"
  payments ||--o{ payment_allocations : "split into"
  fee_installments ||--o{ payment_allocations : "settled by"
  payments ||--o| receipts : "proof"
  payments ||--o{ refunds : "reversed by"
```
