'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ActivityList } from '@/components/activity-list';
import { Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

type Rec = {
  id: string;
  checkIn: string;
  checkOut: string | null;
  late: boolean;
  verdict: string;
  distanceM: number | null;
  riskFlags: string[];
};
type StaffRef = { id: string; employeeCode: string; fullName: string; staffType: string };
type Daily = {
  date: string;
  shiftStart: string;
  lateGraceMin: number;
  totals: {
    staff: number;
    present: number;
    late: number;
    absent: number;
    onLeave: number;
    holiday: number;
    flagged: number;
  };
  staff: { staff: StaffRef; branches: { id: string; code: string }[]; status: string; record: Rec | null }[];
};
type Monthly = {
  month: string;
  from: string;
  to: string;
  note: string;
  staff: {
    staff: StaffRef;
    branches: string[];
    workingDays: number;
    present: number;
    late: number;
    onLeave: number;
    absent: number;
    flagged: number;
    pct: number | null;
  }[];
};

const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TYPE: Record<string, string> = {
  branch_admin: 'Branch Admin',
  trainer: 'Trainer',
  receptionist: 'Receptionist',
  accountant: 'Accountant',
};

export default function StaffAttendancePage() {
  const me = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<'daily' | 'monthly' | 'corrections'>('daily');
  const [day, setDay] = useState(ymd());
  const [month, setMonth] = useState(ymd().slice(0, 7));
  const [edit, setEdit] = useState<{ staff: StaffRef; record: Rec | null } | null>(null);
  const [form, setForm] = useState({ checkIn: '', checkOut: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const daily = useLoad(
    () => api<{ data: Daily }>(`/attendance/staff/daily${qs({ date: day })}`).then((r) => r.data),
    [day],
  );
  const monthly = useLoad(
    () =>
      tab === 'monthly'
        ? api<{ data: Monthly }>(`/attendance/staff/monthly${qs({ month })}`).then((r) => r.data)
        : Promise.resolve(null),
    [tab, month],
  );
  const d = daily.data;

  async function save() {
    if (!edit) return;
    setBusy(true);
    try {
      if (edit.record) {
        await api(`/attendance/staff/records/${edit.record.id}`, {
          method: 'PATCH',
          body: {
            ...(form.checkIn ? { checkIn: form.checkIn } : {}),
            ...(form.checkOut ? { checkOut: form.checkOut } : {}),
            reason: form.reason.trim(),
          },
        });
      } else {
        await api('/attendance/staff/manual', {
          method: 'POST',
          body: {
            staffId: edit.staff.id,
            date: day,
            checkIn: form.checkIn,
            ...(form.checkOut ? { checkOut: form.checkOut } : {}),
            reason: form.reason.trim(),
          },
        });
      }
      toast('Save ho gaya (audit mein purani value ke saath)');
      setEdit(null);
      daily.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Staff attendance" />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'daily', label: 'Daily' },
          { key: 'monthly', label: 'Monthly report' },
          ...(can(me, 'audit.read') ? [{ key: 'corrections' as const, label: 'Corrections log' }] : []),
        ]}
      />
      {tab === 'daily' && (
        <div className="space-y-6">
          <Field label="Din">
            <Input className="max-w-48" type="date" value={day} max={ymd()} onChange={(e) => setDay(e.target.value)} />
          </Field>
          {daily.error && <Alert>{daily.error}</Alert>}
          {!d ? (
            <Skeleton rows={5} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
                <StatCard label="Staff" value={String(d.totals.staff)} />
                <StatCard
                  label="Present"
                  value={String(d.totals.present)}
                  sub={`${d.totals.late} late (shift ${d.shiftStart} + ${d.lateGraceMin} min)`}
                />
                <StatCard label="Absent" value={String(d.totals.absent)} />
                <StatCard label="Leave / holiday" value={`${d.totals.onLeave} / ${d.totals.holiday}`} />
                <StatCard label="Check karne layak" value={String(d.totals.flagged)} sub="location / time flags" />
              </div>
              <Card>
                <Table
                  head={['Staff', 'Role', 'Branch', 'Status', 'In', 'Out', 'Flags', '']}
                  empty={d.staff.length === 0}
                >
                  {d.staff.map((s) => (
                    <tr key={s.staff.id}>
                      <Td>
                        <Link href={`/staff/${s.staff.id}`} className="text-indigo">
                          {s.staff.fullName}
                        </Link>
                        <div className="font-mono text-xs text-muted">{s.staff.employeeCode}</div>
                      </Td>
                      <Td className="text-xs">{TYPE[s.staff.staffType] ?? s.staff.staffType}</Td>
                      <Td>{s.branches.map((b) => b.code).join(', ')}</Td>
                      <Td>
                        <StatusChip status={s.status} />
                      </Td>
                      <Td>{s.record?.checkIn ?? '-'}</Td>
                      <Td>{s.record?.checkOut ?? '-'}</Td>
                      <Td className="text-xs">
                        {s.record && s.record.verdict !== 'ok' && (
                          <span className="text-warning">{s.record.verdict} </span>
                        )}
                        {s.record?.riskFlags.join(', ')}
                        {s.record?.distanceM != null && ` · ${s.record.distanceM} m`}
                      </Td>
                      <Td className="text-right">
                        {can(me, 'attendance.correct') &&
                          s.staff.id !== me.user.id &&
                          (s.record || s.status === 'absent') && (
                            <button
                              className="text-xs text-indigo"
                              onClick={() => {
                                setForm({
                                  checkIn: s.record?.checkIn ?? '',
                                  checkOut: s.record?.checkOut ?? '',
                                  reason: '',
                                });
                                setEdit({ staff: s.staff, record: s.record });
                              }}
                            >
                              {s.record ? 'Correct' : 'Manual entry'}
                            </button>
                          )}
                      </Td>
                    </tr>
                  ))}
                </Table>
                <p className="mt-3 text-xs text-muted">
                  Check-in/out staff khud mobile app se karta hai (location sirf us waqt). Admin apni attendance khud
                  edit nahi kar sakta.
                </p>
              </Card>
            </>
          )}
        </div>
      )}
      {tab === 'monthly' && (
        <Card
          action={
            <Button
              variant="ghost"
              disabled={!monthly.data}
              onClick={() =>
                monthly.data &&
                downloadCsv(
                  `staff-attendance-${monthly.data.month}`,
                  [
                    'Code',
                    'Naam',
                    'Role',
                    'Branch',
                    'Working days',
                    'Present',
                    'Late',
                    'Leave',
                    'Absent',
                    'Flagged',
                    '%',
                  ],
                  monthly.data.staff.map((s) => [
                    s.staff.employeeCode,
                    s.staff.fullName,
                    TYPE[s.staff.staffType],
                    s.branches.join(' '),
                    s.workingDays,
                    s.present,
                    s.late,
                    s.onLeave,
                    s.absent,
                    s.flagged,
                    s.pct,
                  ]),
                )
              }
            >
              CSV export
            </Button>
          }
        >
          <Field label="Mahina">
            <Input
              className="mb-4 max-w-48"
              type="month"
              value={month}
              max={ymd().slice(0, 7)}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
          {monthly.error && <Alert>{monthly.error}</Alert>}
          {!monthly.data ? (
            <Skeleton />
          ) : (
            <>
              <Table
                head={['Staff', 'Branch', 'Working', 'Present', 'Late', 'Leave', 'Absent', '%']}
                empty={monthly.data.staff.length === 0}
              >
                {monthly.data.staff.map((s) => (
                  <tr key={s.staff.id}>
                    <Td>
                      {s.staff.fullName} <span className="text-xs text-muted">{TYPE[s.staff.staffType]}</span>
                    </Td>
                    <Td>{s.branches.join(', ')}</Td>
                    <Td>{s.workingDays}</Td>
                    <Td>{s.present}</Td>
                    <Td className={s.late ? 'text-warning' : ''}>{s.late}</Td>
                    <Td>{s.onLeave}</Td>
                    <Td className={s.absent ? 'text-danger' : ''}>{s.absent}</Td>
                    <Td>{s.pct == null ? '-' : `${s.pct}%`}</Td>
                  </tr>
                ))}
              </Table>
              <p className="mt-3 text-xs text-muted">{monthly.data.note}</p>
            </>
          )}
        </Card>
      )}
      {tab === 'corrections' && (
        <Card title="Staff attendance: manual entries aur corrections">
          <ActivityList filters={{ action: 'staff_attendance.' }} />
        </Card>
      )}
      <Modal
        open={!!edit}
        title={edit ? `${edit.record ? 'Correction' : 'Manual entry'}: ${edit.staff.fullName}` : ''}
        onClose={() => setEdit(null)}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Check-in">
              <Input
                type="time"
                value={form.checkIn}
                onChange={(e) => setForm({ ...form, checkIn: e.target.value })}
                required={!edit?.record}
              />
            </Field>
            <Field label="Check-out">
              <Input
                type="time"
                value={form.checkOut}
                onChange={(e) => setForm({ ...form, checkOut: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Reason (zaroori, audit mein)">
            <Input
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              minLength={3}
              maxLength={300}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy || form.reason.trim().length < 3 || (!edit?.record && !form.checkIn)}>
              Save
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
