'use client';

import { useState } from 'react';
import { ActivityList, type AuditRow } from '@/components/activity-list';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { dateTime } from '@/lib/format';
import { useMe } from '@/lib/session-context';
import type { Branch, StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

const ACTIONS = [
  ['', 'All actions'],
  ['auth.', 'Login / password'],
  ['branch.', 'Branch'],
  ['staff.', 'Staff'],
  ['student.', 'Student'],
  ['enrollment.', 'Enrollment'],
  ['batch.', 'Batch'],
  ['course.', 'Course'],
  ['fee', 'Fees / plans'],
  ['discount.', 'Discount'],
  ['payment.', 'Payment'],
  ['refund.', 'Refund'],
  ['cash.', 'Cash closing'],
  ['expense.', 'Expense'],
  ['attendance', 'Student attendance'],
  ['staff_attendance.', 'Staff attendance'],
  ['admission', 'Admission'],
  ['role.', 'Role / access'],
  ['user.', 'User block / delete'],
  ['holiday.', 'Holiday'],
  ['announcement.', 'Announcement'],
  ['lms.', 'Learning (LMS)'],
  ['online_payment.', 'Online payment'],
];

/** Browser ka aaj se n din pehle: "YYYY-MM-DD" (local) */
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const PERIODS = [
  ['', 'Custom dates'],
  ['last180', 'Last 180 days'],
  ['older180', 'Older than 180 days'],
] as const;

/**
 * Activity filters + list + (Super Admin) CSV download.
 * `branch` diya ho toh branch fixed (branch page ka Activity tab); warna branch chunne ka dropdown.
 */
export function ActivityExplorer({ branch }: { branch?: { id: string; code: string; name: string } }) {
  const me = useMe();
  const isSuperAdmin = me.roles.some((r) => r.key === 'super_admin');
  const [period, setPeriod] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'danger' | 'success'; text: string } | null>(null);
  const branches = useLoad(
    () => (branch ? Promise.resolve([] as Branch[]) : api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data)),
    [branch?.id],
  );
  const [form, setForm] = useState({
    branchId: branch?.id ?? '',
    actorUserId: '',
    deletions: '',
    action: '',
    entityType: '',
    from: '',
    to: '',
  });
  const [filters, setFilters] = useState(form);
  // "Kisne kiya": chuni branch ka staff (Branch Admin pehle), warna sabka
  const staff = useLoad(
    () =>
      api<Paged<StaffMember>>(`/staff${qs({ branchId: form.branchId || undefined, pageSize: 100 })}`).then((r) =>
        [...r.data].sort(
          (a, b) =>
            Number(b.staffType === 'branch_admin') - Number(a.staffType === 'branch_admin') ||
            a.fullName.localeCompare(b.fullName),
        ),
      ),
    [form.branchId],
  );
  const staffLabel = (t: StaffMember['staffType']) =>
    t === 'branch_admin' ? 'Branch Admin' : t === 'trainer' ? 'Trainer' : 'Accountant';
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    if (k === 'from' || k === 'to') setPeriod('');
    // branch badli toh pichhli branch ka "Who" hata do
    setForm((f) => ({ ...f, [k]: e.target.value, ...(k === 'branchId' ? { actorUserId: '' } : {}) }));
  };
  const pickPeriod = (v: string) => {
    setPeriod(v);
    if (v === 'last180') setForm((f) => ({ ...f, from: daysAgo(180), to: daysAgo(0) }));
    if (v === 'older180') setForm((f) => ({ ...f, from: '', to: daysAgo(181) }));
  };

  /** Super Admin: filter ki saari entries CSV mein (purani tareekh bhi) */
  const download = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ data: AuditRow[]; meta: { total: number } }>(`/audit-logs/export${qs(form)}`);
      const chosen = branch ?? branches.data?.find((b) => b.id === form.branchId);
      downloadCsv(
        `activity-${chosen?.code ?? 'all-branches'}-${form.from || 'start'}-to-${form.to || 'today'}`,
        [
          'When',
          'Branch',
          'Who',
          'Email / phone',
          'Action',
          'Record type',
          'Record ID',
          'Before',
          'After',
          'Request ID',
        ],
        r.data.map((x) => [
          dateTime(x.createdAt),
          x.branch ? `${x.branch.code} ${x.branch.name}` : 'Institute',
          x.actor ? (x.actor.name ?? x.actor.email ?? x.actor.phone) : 'System',
          x.actor ? (x.actor.email ?? x.actor.phone) : '',
          x.action,
          x.entityType,
          x.entityId,
          x.before == null ? '' : JSON.stringify(x.before),
          x.after == null ? '' : JSON.stringify(x.after),
          x.requestId,
        ]),
      );
      setMsg({ tone: 'success', text: `${r.meta.total} entries downloaded.` });
    } catch (e) {
      setMsg({ tone: 'danger', text: e instanceof Error ? e.message : 'Download failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={(e) => {
          e.preventDefault();
          setFilters(form);
        }}
      >
        {!branch && (
          <Field label="Branch">
            <Select value={form.branchId} onChange={set('branchId')}>
              <option value="">All</option>
              {branches.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Who">
          <Select value={form.actorUserId} onChange={set('actorUserId')}>
            <option value="">Everyone</option>
            {staff.data?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({staffLabel(m.staffType)})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Action">
          <Select value={form.action} onChange={set('action')}>
            {ACTIONS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Record type">
          <Input value={form.entityType} onChange={set('entityType')} placeholder="e.g. payment" />
        </Field>
        <Field label="Period">
          <Select value={period} onChange={(e) => pickPeriod(e.target.value)}>
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input type="date" value={form.from} onChange={set('from')} />
        </Field>
        <Field label="To">
          <Input type="date" value={form.to} onChange={set('to')} />
        </Field>
        <label className="flex items-end gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={form.deletions === 'true'}
            onChange={(e) => setForm((f) => ({ ...f, deletions: e.target.checked ? 'true' : '' }))}
          />
          Only deletions / cancellations
        </label>
        <div className="flex items-end">
          <Button type="submit" className="w-full">
            Filter
          </Button>
        </div>
      </form>
      {isSuperAdmin && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Button type="button" variant="ghost" disabled={busy} onClick={download}>
            {busy ? 'Preparing file…' : 'Download CSV'}
          </Button>
          <span className="text-xs text-muted">
            Downloads every entry for the chosen branch and dates (up to 20,000 per file). Older entries are never
            deleted, so any past period can be downloaded.
          </span>
        </div>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <ActivityList filters={filters} pageSize={25} />
      <p className="mt-3 text-xs text-muted">
        The audit log is read-only (entries cannot be edited or deleted). The backend hides values such as passwords,
        tokens and OTPs.
      </p>
    </>
  );
}
