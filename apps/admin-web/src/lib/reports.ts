/** /reports/* response types */
export type Overview = {
  asOf: string;
  branches: { total: number; active: number; inactive: number };
  students: { total: number; active: number };
  trainers: number;
  branchAdmins: number;
  courses: { total: number; published: number };
  batches: { total: number; running: number; upcoming: number };
  today: { admissions: number; enrollments: number };
  finance: {
    totalCollected: string;
    collectedThisMonth: string;
    pendingFees: string;
    refundedTotal: string;
    collectedToday: string;
    paymentsToday: string;
    upcomingInstallments7d: string;
    upcomingInstallmentCount7d: string;
  } | null;
  employees: { receptionists: number; accountants: number };
  attendance: {
    students: {
      date: string;
      batches: number;
      marked: number;
      present: number;
      late: number;
      absent: number;
      total: number;
      pct: number | null;
    };
    staff: { date: string; staff: number; present: number; late: number; absent: number; onLeave: number } | null;
  } | null;
};

export type Trends = {
  months: {
    month: string;
    admissions: number;
    enrollments: number;
    collection: string | null;
    attendancePct?: number | null;
  }[];
};

export type BranchRow = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  students: number;
  activeEnrollments: number;
  admissions: number;
  trainers: number;
  collected: string | null;
  pendingFees: string | null;
};
export type BranchSummary = { from: string; to: string; branches: BranchRow[] };

export type Finance = {
  from: string;
  to: string;
  collected: { amount: string; count: number };
  refundedPaid: string;
  netCollection: string;
  voided: { amount: string; count: number };
  pendingFees: { amount: string; accounts: number };
  overdue: { amount: string; installments: number };
  byMode: { mode: string; amount: string; count: number }[];
  byBranch: {
    branch: { id: string; code: string; name: string };
    amount: string;
    count: number;
  }[];
  monthly: { month: string; amount: string; count: number }[];
  refunds: { status: string; amount: string; count: number }[];
  discounts: { status: string; amount: string; count: number }[];
  installments: { status: string; count: number; due: string; paid: string }[];
};

export type Academic = {
  courses: {
    id: string;
    code: string;
    title: string;
    batches: number;
    activeEnrollments: number;
  }[];
  batches: {
    id: string;
    code: string;
    name: string;
    status: string;
    branch: { id: string; code: string };
    capacity: number | null;
    enrolled: number;
    fillPct: number | null;
  }[];
};

/** Chart ke liye number (sirf drawing); dikhata string hai */
export const num = (s: string | null | undefined) => (s ? Number(s) : 0);
