import type { NotificationCategory, NotificationType } from '../generated/prisma/client';

/**
 * Phase 10: saare notification texts ek jagah (English only, code mein - DB mein nahi, taaki
 * koi admin galti se doosri bhasha ka text na daal sake). Har template ke variables typed hain.
 *
 * Naya trigger? Yahan template jodo, phir `NotificationsService.send(tx, { template, vars, ... })`.
 */
type Vars<P extends string> = Record<P, string>;

interface Template<P extends string> {
  category: NotificationCategory;
  type: NotificationType;
  title: (v: Vars<P>) => string;
  body: (v: Vars<P>) => string;
}

const t = <P extends string = never>(
  category: NotificationCategory,
  type: NotificationType,
  title: string | ((v: Vars<P>) => string),
  body: (v: Vars<P>) => string,
): Template<P> => ({
  category,
  type,
  title: typeof title === 'string' ? () => title : title,
  body,
});

export const TEMPLATES = {
  // ---------------------------------------------------------------- fees / finance
  'payment.success': t<'amount' | 'receiptNo'>(
    'fees',
    'payment_received',
    'Payment received',
    (v) => `We received your online payment of Rs. ${v.amount}. Receipt ${v.receiptNo}.`,
  ),
  'payment.online_received': t<'amount' | 'receiptNo'>(
    'fees',
    'payment_received',
    'Online fee payment received',
    (v) => `Rs. ${v.amount} received online. Receipt ${v.receiptNo}.`,
  ),
  'payment.needs_review': t<'amount' | 'reason'>(
    'fees',
    'general',
    'Online payment needs review',
    (v) => `Rs. ${v.amount} was paid online but could not be applied: ${v.reason}`,
  ),
  'discount.approval_pending': t<'amount'>(
    'fees',
    'general',
    'Discount approval pending',
    (v) => `Discount ${v.amount} needs your approval`,
  ),
  'refund.approval_pending': t<'amount' | 'reason'>(
    'fees',
    'general',
    'Refund approval pending',
    (v) => `Refund ${v.amount} requested: ${v.reason}`,
  ),

  // ---------------------------------------------------------------- admissions / attendance
  'admission.request_new': t<'student' | 'studentCode' | 'course'>(
    'academics',
    'general',
    'New admission request',
    (v) => `${v.student} (${v.studentCode}) requested admission to ${v.course}`,
  ),
  'admission.approved': t<'course'>(
    'academics',
    'general',
    'Admission approved',
    (v) => `Your admission to ${v.course} is confirmed.`,
  ),
  'admission.rejected': t<'course' | 'note'>(
    'academics',
    'general',
    'Admission request not approved',
    (v) => `${v.course}: ${v.note}`,
  ),
  'attendance.correction_request': t<'student' | 'studentCode' | 'date' | 'batch' | 'from' | 'to'>(
    'attendance',
    'attendance',
    'Attendance correction request',
    (v) => `${v.student} (${v.studentCode}): ${v.date} ${v.batch} - ${v.from} to ${v.to}`,
  ),
  'attendance.corrected': t<'status'>(
    'attendance',
    'attendance',
    'Attendance corrected',
    (v) => `Your attendance correction request was approved (${v.status}).`,
  ),
  'attendance.correction_rejected': t<'note'>(
    'attendance',
    'attendance',
    'Attendance correction not approved',
    (v) => v.note,
  ),

  // ---------------------------------------------------------------- announcements
  'announcement.new': t<'title' | 'body'>(
    'announcements',
    'announcement',
    (v) => v.title,
    (v) => v.body,
  ),

  // ---------------------------------------------------------------- learning
  'lesson.new': t<'title' | 'course'>(
    'academics',
    'learning',
    'New lesson published',
    (v) => `${v.title} is now available in ${v.course}.`,
  ),
  'lesson.new_video': t<'title' | 'course'>(
    'academics',
    'learning',
    'New video lesson',
    (v) => `${v.title} is now available in ${v.course}.`,
  ),
  'material.new': t<'title' | 'course'>(
    'academics',
    'learning',
    'New study material',
    (v) => `${v.title} was added to ${v.course}.`,
  ),
  'material.new_video': t<'title' | 'course'>(
    'academics',
    'learning',
    'New video uploaded',
    (v) => `${v.title} was added to ${v.course}.`,
  ),
  'test.new': t<'title' | 'course' | 'when'>(
    'academics',
    'learning',
    'New test published',
    (v) => `${v.title} (${v.course}).${v.when}`,
  ),
  'test.upcoming': t<'title' | 'course' | 'when'>(
    'academics',
    'learning',
    'Upcoming test',
    (v) => `${v.title} (${v.course}).${v.when}`,
  ),
  'quiz.new': t<'title' | 'course' | 'when'>(
    'academics',
    'learning',
    'New quiz available',
    (v) => `${v.title} (${v.course}).${v.when}`,
  ),
  'result.published': t<'title'>(
    'academics',
    'result',
    'Test result available',
    (v) => `Your result for ${v.title} is ready.`,
  ),
  'assignment.new': t<'title' | 'due'>(
    'academics',
    'learning',
    'New assignment',
    (v) => `${v.title} is due on ${v.due}.`,
  ),
  'assignment.graded': t<'title' | 'marks' | 'max'>(
    'academics',
    'result',
    'Assignment graded',
    (v) => `${v.title}: ${v.marks} / ${v.max}.`,
  ),
  'assignment.returned': t<'title'>(
    'academics',
    'learning',
    'Trainer feedback',
    (v) => `${v.title} was returned for correction.`,
  ),
  'submission.received': t<'title'>(
    'academics',
    'learning',
    'Submission received',
    (v) => `A student submitted ${v.title}.`,
  ),
  'course.completed': t<'course'>(
    'academics',
    'learning',
    'Course completed',
    (v) => `Congratulations! You have completed ${v.course}.`,
  ),
  'class.scheduled': t<'title' | 'when'>(
    'academics',
    'learning',
    'New class scheduled',
    (v) => `${v.title} on ${v.when}.`,
  ),
  'class.recording': t<'title'>(
    'academics',
    'learning',
    'Class recording available',
    (v) => `The recording of ${v.title} is ready to watch.`,
  ),

  // ---------------------------------------------------------------- scheduler reminders
  'fee.due_soon': t<'amount' | 'batch' | 'date'>(
    'fees',
    'fee_due',
    'Fee due soon',
    (v) => `Rs. ${v.amount} for ${v.batch} is due on ${v.date}.`,
  ),
  'fee.due_today': t<'amount' | 'batch'>(
    'fees',
    'fee_due',
    'Fee due today',
    (v) => `Rs. ${v.amount} for ${v.batch} is due today.`,
  ),
  'fee.overdue': t<'amount' | 'batch' | 'date'>(
    'fees',
    'fee_due',
    'Fee overdue',
    (v) => `Rs. ${v.amount} for ${v.batch} was due on ${v.date}. Please pay as soon as possible.`,
  ),
  'fee.pending_alert': t<'count' | 'amount' | 'branch'>(
    'finance',
    'fee_due',
    'Pending fee alert',
    (v) => `${v.count} overdue installment(s) in ${v.branch}, total Rs. ${v.amount}.`,
  ),
  'class.upcoming': t<'title' | 'time'>(
    'academics',
    'learning',
    'Class starting soon',
    (v) => `${v.title} starts at ${v.time}.`,
  ),
  'test.starting': t<'title' | 'time'>(
    'academics',
    'learning',
    'Test starting soon',
    (v) => `${v.title} opens at ${v.time}.`,
  ),
  'system.job_failed': t<'job'>(
    'system',
    'system',
    'Scheduled job failed',
    (v) => `The scheduled job "${v.job}" failed. Check System > Jobs in the admin panel.`,
  ),
} as const;

export type TemplateKey = keyof typeof TEMPLATES;
export type TemplateVars<K extends TemplateKey> = Parameters<(typeof TEMPLATES)[K]['body']>[0];
export const TEMPLATE_KEYS = Object.keys(TEMPLATES) as TemplateKey[];
