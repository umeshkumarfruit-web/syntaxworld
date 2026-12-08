/**
 * PERMISSION CATALOG - single source of truth.
 * Phase 2 mein approve hua design: docs/06-role-permission-matrix.md + docs/artifacts/syntaxworld-api-design.html
 * (har endpoint ka "roles" + "permission" column se automatic nikala gaya, 81 permissions).
 *
 * Scope permission se alag hai:
 *  - super_admin: apne institute ki SAARI branches (user_roles.branch_id = NULL)
 *  - branch_admin: sirf assigned branch (user_roles.branch_id = branch)
 *  - trainer: sirf assigned batches / students
 *  - student: sirf apna data
 * Code hamesha permission key check karta hai, role ka naam nahi.
 */
export const ROLE_KEYS = [
  'super_admin',
  'branch_admin',
  'trainer',
  'student',
  'accountant',
  'developer',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_NAMES: Record<RoleKey, string> = {
  super_admin: 'Super Admin',
  branch_admin: 'Branch Admin',
  trainer: 'Trainer',
  student: 'Student',
  accountant: 'Accountant',
  developer: 'Developer',
};

/**
 * Jo roles app ke andar (Staff / Roles page se) diye ja sakte hain. "developer" yahan NAHI hai:
 * woh sirf server par `prisma/create-developer.ts` script se banta hai, taaki Super Admin
 * khud ko developer bana kar OTP/permissions se bach na sake.
 */
export const ASSIGNABLE_ROLE_KEYS = ROLE_KEYS.filter((k) => k !== 'developer');

export interface PermissionDef {
  key: string;
  module: string;
  description: string;
  roles: readonly RoleKey[];
}

export const PERMISSIONS = [
  {
    key: 'announcements.create',
    module: 'announcements',
    description: 'Announcement banana',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'announcements.delete',
    module: 'announcements',
    description: 'Announcement hatana',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assessments.create',
    module: 'assessments',
    description: 'Create tests and quizzes',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assessments.publish',
    module: 'assessments',
    description: 'Publish tests and quizzes',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assessments.read',
    module: 'assessments',
    description: 'View tests and quizzes',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'assessments.results.read',
    module: 'assessments',
    description: 'View test results',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assessments.update',
    module: 'assessments',
    description: 'Edit tests and quizzes',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assignments.create',
    module: 'assignments',
    description: 'Create assignments',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assignments.grade',
    module: 'assignments',
    description: 'Review and grade assignments',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'assignments.read',
    module: 'assignments',
    description: 'View assignments',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'attendance.correct',
    module: 'attendance',
    description: 'Attendance correction (audited)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'attendance.mark',
    module: 'attendance',
    description: 'Student attendance lagana',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'attendance.read',
    module: 'attendance',
    description: 'Attendance dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'attendance.self',
    module: 'attendance',
    description: 'Apni geofence attendance',
    roles: ['branch_admin', 'trainer', 'accountant'],
  },
  {
    key: 'attendance.zones.manage',
    module: 'attendance',
    description: 'Attendance zones (location + range) banana / badalna',
    roles: ['super_admin', 'branch_admin', 'developer'],
  },
  {
    key: 'attendance.staff.read',
    module: 'attendance',
    description: 'Staff attendance dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'audit.read',
    module: 'audit',
    description: 'Audit logs dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'batches.assign_trainer',
    module: 'batches',
    description: 'Batch mein trainer assign karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'batches.create',
    module: 'batches',
    description: 'Batch banana',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'batches.read',
    module: 'batches',
    description: 'Batches dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student', 'accountant'],
  },
  {
    key: 'batches.update',
    module: 'batches',
    description: 'Batch edit karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'branches.create',
    module: 'branches',
    description: 'Branch banana',
    roles: ['super_admin'],
  },
  {
    key: 'branches.delete',
    module: 'branches',
    description: 'Branch band karna',
    roles: ['super_admin'],
  },
  {
    key: 'branches.read',
    module: 'branches',
    description: 'Branches dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'branches.profile.update',
    module: 'branches',
    description:
      'Apni branch ka naam, address, phone, logo, theme badalna (code / band karna nahi)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'branches.update',
    module: 'branches',
    description: 'Branch edit karna',
    roles: ['super_admin'],
  },
  {
    key: 'cash.close',
    module: 'cash',
    description: 'Roz ka cash closing',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'cash.read',
    module: 'cash',
    description: 'Cash closing dekhna',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'courses.create',
    module: 'courses',
    description: 'Course banana',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'courses.delete',
    module: 'courses',
    description: 'Course hatana',
    roles: ['super_admin'],
  },
  {
    key: 'courses.read',
    module: 'courses',
    description: 'Courses dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student', 'accountant'],
  },
  {
    key: 'courses.update',
    module: 'courses',
    description: 'Course edit karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'dashboard.read',
    module: 'dashboard',
    description: 'Dashboard dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer', 'accountant'],
  },
  {
    key: 'devices.approve',
    module: 'devices',
    description: 'Device approve karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'devices.read',
    module: 'devices',
    description: 'Devices dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'enrollments.create',
    module: 'enrollments',
    description: 'Enrollment karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'enrollments.read',
    module: 'enrollments',
    description: 'Enrollments dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'enrollments.update',
    module: 'enrollments',
    description: 'Enrollment badalna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'expenses.create',
    module: 'expenses',
    description: 'Kharcha jodna',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'expenses.delete',
    module: 'expenses',
    description: 'Kharcha hatana',
    roles: ['super_admin'],
  },
  {
    key: 'expenses.read',
    module: 'expenses',
    description: 'Kharche dekhna',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'expenses.update',
    module: 'expenses',
    description: 'Kharcha edit karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'fees.collect',
    module: 'fees',
    description: 'Cash/UPI fees lena',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'fees.discount.apply',
    module: 'fees',
    description: 'Discount dena (limit ke andar)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'fees.discount.approve',
    module: 'fees',
    description: 'Limit se zyada discount approve karna',
    roles: ['super_admin'],
  },
  {
    key: 'fees.plans.manage',
    module: 'fees',
    description: 'Fee plans banana/badalna (Branch Admin: sirf apni branch ke course)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'fees.plans.read',
    module: 'fees',
    description: 'Fee plans dekhna',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'fees.read',
    module: 'fees',
    description: 'Fees, EMI aur pending dues dekhna',
    roles: ['super_admin', 'branch_admin', 'student', 'accountant'],
  },
  {
    key: 'fees.reschedule',
    module: 'fees',
    description: 'EMI set/reschedule karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'files.upload',
    module: 'files',
    description: 'File upload karna',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'holidays.manage',
    module: 'holidays',
    description: 'Holidays manage karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'institute.read',
    module: 'institute',
    description: 'Institute details dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'institute.settings.update',
    module: 'institute',
    description: 'Institute settings badalna',
    roles: ['super_admin'],
  },
  {
    key: 'leave.apply',
    module: 'leave',
    description: 'Leave apply karna',
    roles: ['branch_admin', 'trainer', 'accountant'],
  },
  {
    key: 'leave.decide',
    module: 'leave',
    description: 'Leave approve/reject karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'leave.read',
    module: 'leave',
    description: 'Leaves dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer', 'accountant'],
  },
  {
    key: 'system.jobs.read',
    module: 'system',
    description: 'View scheduled job runs',
    roles: ['super_admin'],
  },
  {
    key: 'notifications.logs.read',
    module: 'notifications',
    description: 'View notification delivery logs',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'lectures.manage',
    module: 'lectures',
    description: 'Manage lectures',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'lectures.read',
    module: 'lectures',
    description: 'View lectures',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'materials.create',
    module: 'materials',
    description: 'Upload study material',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'materials.delete',
    module: 'materials',
    description: 'Delete study material',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'materials.read',
    module: 'materials',
    description: 'View study material',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'materials.update',
    module: 'materials',
    description: 'Edit study material',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'payments.read',
    module: 'payments',
    description: 'Payments dekhna',
    roles: ['super_admin', 'branch_admin', 'student', 'accountant'],
  },
  {
    key: 'payments.void',
    module: 'payments',
    description: 'Payment void karna (reason ke saath)',
    roles: ['super_admin'],
  },
  {
    key: 'receipts.read',
    module: 'receipts',
    description: 'Receipts dekhna',
    roles: ['super_admin', 'branch_admin', 'student', 'accountant'],
  },
  {
    key: 'refunds.approve',
    module: 'refunds',
    description: 'Refund approve/reject/paid',
    roles: ['super_admin'],
  },
  {
    key: 'refunds.request',
    module: 'refunds',
    description: 'Refund request karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'reports.academic',
    module: 'reports',
    description: 'Academic reports',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'reports.finance',
    module: 'reports',
    description: 'Finance reports',
    roles: ['super_admin', 'branch_admin', 'accountant'],
  },
  {
    key: 'roles.assign',
    module: 'roles',
    description: 'Role assign karna',
    roles: ['super_admin'],
  },
  {
    key: 'roles.manage',
    module: 'roles',
    description: 'Roles aur permissions manage karna',
    roles: ['super_admin'],
  },
  { key: 'roles.read', module: 'roles', description: 'Roles dekhna', roles: ['super_admin'] },
  {
    key: 'salary.manage',
    module: 'salary',
    description: 'Salary manage karna',
    roles: ['super_admin'],
  },
  {
    key: 'salary.read',
    module: 'salary',
    description: 'Salary dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'staff.block',
    module: 'staff',
    description: 'Staff block/unblock',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'staff.create',
    module: 'staff',
    description: 'Staff banana',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'staff.read',
    module: 'staff',
    description: 'Staff dekhna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'staff.update',
    module: 'staff',
    description: 'Staff edit karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'students.create',
    module: 'students',
    description: 'Admission karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'students.delete',
    module: 'students',
    description: 'Student hatana (soft)',
    roles: ['super_admin'],
  },
  {
    key: 'students.purge',
    module: 'students',
    description: 'Student account permanently delete (BA sirf apni branch)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'students.documents',
    module: 'students',
    description: 'Student documents',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'students.read',
    module: 'students',
    description: 'Students dekhna',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'students.update',
    module: 'students',
    description: 'Student edit karna',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'certificates.issue',
    module: 'certificates',
    description: 'Issue course completion certificates',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'certificates.read',
    module: 'certificates',
    description: 'View certificates',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'lessons.manage',
    module: 'lessons',
    description: 'Manage course modules and lessons',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  {
    key: 'lessons.read',
    module: 'lessons',
    description: 'View course modules and lessons',
    roles: ['super_admin', 'branch_admin', 'trainer', 'student'],
  },
  {
    key: 'lms.reports.read',
    module: 'lms',
    description: 'View learning reports',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'questions.manage',
    module: 'questions',
    description: 'Manage the question bank',
    roles: ['super_admin', 'branch_admin', 'trainer'],
  },
  // Phase 9: finance
  {
    key: 'finance.gateway.read',
    module: 'finance',
    description: 'View branch payment gateway settings (never secrets)',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'finance.gateway.manage',
    module: 'finance',
    description: 'Connect, verify, activate and disable branch payment accounts',
    roles: ['super_admin', 'branch_admin'],
  },
  {
    key: 'finance.gateway.live',
    module: 'finance',
    description: 'Manage live-mode (real money) payment accounts',
    roles: ['super_admin'],
  },
  // Developer console: admin logins badalna, bina OTP delete + Trash se recover (sirf developer role)
  {
    key: 'developer.console',
    module: 'developer',
    description: 'Developer console: admin logins, delete and recover admins/branches',
    roles: ['developer'],
  },
] as const satisfies readonly PermissionDef[];

export type PermissionKey = (typeof PERMISSIONS)[number]['key'];

export function permissionsForRole(role: RoleKey): PermissionKey[] {
  return PERMISSIONS.filter((p) => (p.roles as readonly RoleKey[]).includes(role)).map(
    (p) => p.key,
  );
}
