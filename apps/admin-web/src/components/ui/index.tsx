'use client';

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { inr } from '@/lib/format';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({
  variant = 'primary',
  className,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'danger';
}) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' &&
          'bg-gradient-to-b from-indigo-hi to-indigo-lo text-white shadow-sm hover:brightness-110',
        variant === 'ghost' && 'border border-line bg-card text-ink hover:bg-pearl',
        variant === 'danger' && 'bg-danger text-white hover:brightness-110',
        className,
      )}
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-lg border border-line bg-card px-3 py-2 text-sm outline-none focus:border-indigo focus:ring-2 focus:ring-indigo/20';

export function Input(p: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...p} className={cx(inputCls, p.className)} />;
}

export function Select(p: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...p} className={cx(inputCls, p.className)} />;
}

export function Card({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-card p-5 shadow-sm">
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="font-display text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  money,
  sub,
}: {
  label: string;
  value: string;
  money?: boolean;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card p-5 shadow-sm">
      <div className="text-xs font-medium uppercase tracking-wide text-muted">{label}</div>
      <div className={cx('mt-2 text-2xl font-semibold', money ? 'money text-money' : 'font-display')}>
        {money ? inr(value) : value}
      </div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

const TONE: Record<string, string> = {
  paid: 'success',
  settled: 'success',
  success: 'success',
  active: 'success',
  approved: 'success',
  partial: 'warning',
  pending: 'warning',
  requested: 'warning',
  open: 'info',
  overdue: 'danger',
  voided: 'danger',
  rejected: 'danger',
  dropped: 'danger',
  refunded: 'muted',
  cancelled: 'muted',
  waived: 'muted',
  blocked: 'danger',
  invited: 'warning',
  inactive: 'muted',
  running: 'success',
  upcoming: 'info',
  completed: 'muted',
  published: 'success',
  draft: 'warning',
  archived: 'muted',
  verified: 'info',
  error: 'danger',
  disabled: 'muted',
};

/** DB value -> dikhne wala naam (DB value nahi badalti) */
const LABEL: Record<string, string> = { running: 'Live', excused: 'Leave' };

export function StatusChip({ status }: { status: string }) {
  const tone = TONE[status] ?? 'muted';
  return (
    <span
      className={cx(
        'inline-block rounded-full px-2.5 py-0.5 text-xs font-medium capitalize',
        tone === 'success' && 'bg-success/10 text-success',
        tone === 'warning' && 'bg-warning/10 text-warning',
        tone === 'danger' && 'bg-danger/10 text-danger',
        tone === 'info' && 'bg-indigo/10 text-indigo',
        tone === 'muted' && 'bg-muted/10 text-muted',
      )}
    >
      {LABEL[status] ?? status}
    </span>
  );
}

export function Money({ v, className }: { v: string | null | undefined; className?: string }) {
  return <span className={cx('money', className)}>{inr(v)}</span>;
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-xs uppercase tracking-wide text-muted">
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
      {empty && <p className="py-8 text-center text-sm text-muted">Nothing found</p>}
    </div>
  );
}

export const Td = ({ children, className }: { children: ReactNode; className?: string }) => (
  <td className={cx('px-3 py-2.5', className)}>{children}</td>
);

export function Alert({ tone = 'danger', children }: { tone?: 'danger' | 'success'; children: ReactNode }) {
  return (
    <div
      role="alert"
      className={cx(
        'rounded-lg px-3 py-2 text-sm',
        tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
      )}
    >
      {children}
    </div>
  );
}

export function PageTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      {action}
    </div>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>
        {total} total · page {page}/{pages}
      </span>
      <div className="flex gap-2">
        <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
