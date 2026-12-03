/** Backend response types (Swagger se generate hone tak haath se) */
export type Branch = { id: string; code: string; name: string };

export type FeeSummary = {
  openAccounts: number;
  totalBalance: string;
  overdue: { installments: number; amount: string };
  dueThisWeek: { installments: number; amount: string };
  collectedThisMonth: string;
  asOf: string;
};

export type Installment = {
  id: string;
  seq: number;
  dueDate: string;
  amountDue: string;
  amountPaid: string;
  status: string;
};

export type FeeAccount = {
  id: string;
  status: string;
  branch: Branch;
  batch: { id: string; code: string; name: string };
  student: { id: string; studentCode: string; fullName: string; photoFileId?: string | null };
  netAmount: string;
  grossAmount: string;
  discountAmount: string;
  paidAmount: string;
  balanceAmount: string;
  nextDue: { seq: number; dueDate: string; amountDue: string } | null;
  overdueCount?: number;
};

export type FeeAccountDetail = FeeAccount & {
  installments: Installment[];
  discounts: { id: string; status: string; amount: string; reason?: string }[];
  payments: {
    id: string;
    amount: string;
    mode: string;
    status: string;
    receivedAt: string;
    receiptNo: string | null;
  }[];
};

export type Payment = {
  id: string;
  branchId: string;
  feeAccountId: string;
  student: { userId: string; fullName: string; studentCode: string; photoFileId?: string | null };
  batch: { id: string; code: string; name: string };
  amount: string;
  refundedAmount: string;
  mode: string;
  status: string;
  upiReference: string | null;
  receivedAt: string;
  receiptNo: string | null;
  voidReason: string | null;
  collectedBy: {
    id: string;
    email: string | null;
    phone: string | null;
  } | null;
};

export type Student = {
  id: string;
  studentCode: string;
  fullName: string;
  photoFileId: string | null;
  homeBranch: Branch;
  email: string | null;
  phone: string | null;
  status: string;
  createdAt: string;
};

export type Batch = {
  id: string;
  code: string;
  name: string;
  status: string;
  branch: Branch;
  courses: { id: string; code: string; title: string }[];
  enrolledCount: number;
  capacity: number;
};

export type FeePlan = {
  id: string;
  name: string;
  totalAmount: string;
  installmentCount: number;
};

export type StaffMember = {
  id: string;
  employeeCode: string;
  fullName: string;
  staffType: 'branch_admin' | 'trainer' | 'accountant';
  subjects: string | null;
  joinedOn: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  lastLoginAt: string | null;
  roles: {
    id: string;
    key: string;
    name: string;
    branchId: string | null;
    branch: { id: string; code: string; name: string } | null;
  }[];
  createdAt: string;
};

export type Role = {
  id: string;
  key: string;
  name: string;
  isSystem: boolean;
  permissions: string[];
};
export type Permission = { key: string; module: string; description: string };
