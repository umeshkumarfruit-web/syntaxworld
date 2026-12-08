'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Empty, Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  PageTitle,
  Pager,
  Select,
  StatCard,
  StatusChip,
  Table,
  Td,
} from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Pct = { present: number; absent: number; late: number; excused: number; total: number; pct: number | null };
type Daily = {
  date: string;
  totals: Pct & { batches: number; marked: number };
  batches: (Pct & {
    batch: { id: string; code: string; name: string; branchCode: string };
    enrolled: number;
    marked: boolean;
    sessions: { id: string; startsAt: string }[];
    /** Timetable mein is din class hai (holiday nahi) */
    classDay: boolean;
    holiday: string | null;
    classDays: string[];
  })[];
  absent: { studentId: string; studentCode: string; fullName: string; batch: string }[];
};
type Session = {
  id: string;
  sessionDate: string;
  startsAt: string;
  batch: { id: string; code: string; name: string };
  summary: Pct;
  records: {
    studentId: string;
    studentCode: string;
    fullName: string;
    status: string;
    source?: 'trainer' | 'self_checkin';
    distanceM?: number | null;
  }[];
};
type SessionRow = Omit<Session, 'records'> & { takenBy: { email: string | null; phone: string | null } };
type Report = {
  from: string;
  to: string;
  batches: (Pct & { batch: { id: string; code: string; name: string }; sessions: number })[];
  students?: (Pct & { userId: string; studentCode: string; fullName: string })[];
};

const STATUSES = ['present', 'absent', 'late', 'excused'] as const;
const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** 'excused' ko app mein Leave kehte hain */
const statusLabel = (s: string) => (s === 'excused' ? 'Leave' : s);
const pctText = (p: number | null) => (p == null ? '-' : `${p}%`);

function MarkModal({
  batch,
  day,
  onDone,
  onClose,
}: {
  batch: { id: string; code: string; name: string };
  day: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const st = useLoad(
    () =>
      api<{ data: { id: string; studentCode: string; fullName: string }[] }>(`/batches/${batch.id}/students`).then(
        (r) => r.data,
      ),
    [batch.id],
  );
  const [marks, setMarks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      await api('/attendance/sessions', {
        method: 'POST',
        body: {
          batchId: batch.id,
          date: day,
          records: (st.data ?? []).map((s) => ({ studentId: s.id, status: marks[s.id] ?? 'present' })),
        },
      });
      toast('Attendance saved');
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open title={`Attendance: ${batch.code} · ${date(day)}`} onClose={onClose} wide>
      {st.loading ? (
        <Skeleton />
      ) : st.data?.length === 0 ? (
        <Empty text="No active students in this batch" />
      ) : (
        <>
          <div className="mb-3 flex gap-2 text-xs">
            <button className="text-indigo" onClick={() => setMarks({})}>
              All present
            </button>
            <button
              className="text-danger"
              onClick={() => setMarks(Object.fromEntries((st.data ?? []).map((s) => [s.id, 'absent'])))}
            >
              All absent
            </button>
          </div>
          <ul className="max-h-[55vh] divide-y divide-line overflow-y-auto">
            {st.data?.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {s.fullName} <span className="font-mono text-xs text-muted">{s.studentCode}</span>
                </span>
                <div className="flex gap-1">
                  {STATUSES.map((x) => (
                    <button
                      key={x}
                      onClick={() => setMarks((m) => ({ ...m, [s.id]: x }))}
                      className={`rounded-md border px-2 py-1 text-xs capitalize ${
                        (marks[s.id] ?? 'present') === x ? 'border-indigo bg-indigo text-white' : 'border-line'
                      }`}
                    >
                      {statusLabel(x)}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {error && <Alert>{error}</Alert>}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function SessionModal({ id, onClose }: { id: string; onClose: () => void }) {
  const me = useMe();
  const toast = useToast();
  const s = useLoad(() => api<{ data: Session }>(`/attendance/sessions/${id}`).then((r) => r.data), [id]);
  const [edit, setEdit] = useState<{ studentId: string; status: string } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function correct() {
    if (!edit) return;
    setBusy(true);
    try {
      await api(`/attendance/sessions/${id}/records/${edit.studentId}`, {
        method: 'PUT',
        body: { status: edit.status, reason: reason.trim() },
      });
      toast('Correction saved (old value kept in audit)');
      setEdit(null);
      setReason('');
      s.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      title={s.data ? `${s.data.batch.code} · ${date(s.data.sessionDate)} ${s.data.startsAt}` : 'Session'}
      onClose={onClose}
      wide
    >
      {!s.data ? (
        <Skeleton />
      ) : (
        <>
          <p className="mb-3 text-sm text-muted">
            Present {s.data.summary.present} · Late {s.data.summary.late} · Absent {s.data.summary.absent} · Leave{' '}
            {s.data.summary.excused} · {pctText(s.data.summary.pct)}
          </p>
          <Table head={['Student', 'Status', '']}>
            {s.data.records.map((r) => (
              <tr key={r.studentId}>
                <Td>
                  {r.fullName} <span className="font-mono text-xs text-muted">{r.studentCode}</span>
                </Td>
                <Td>
                  <StatusChip status={r.status} />
                  {r.source === 'self_checkin' && (
                    <span className="ml-2 text-xs text-muted">
                      Self check-in{r.distanceM != null ? ` · ${r.distanceM} m` : ''}
                    </span>
                  )}
                </Td>
                <Td className="text-right">
                  {can(me, 'attendance.correct') && (
                    <button
                      className="text-xs text-indigo"
                      onClick={() => setEdit({ studentId: r.studentId, status: r.status })}
                    >
                      Correct
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
          {edit && (
            <div className="mt-4 space-y-3 rounded-xl border border-line p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="New status">
                  <Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                    {STATUSES.map((x) => (
                      <option key={x} value={x}>
                        {statusLabel(x)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Reason (required, saved in audit)">
                  <Input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} />
                </Field>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setEdit(null)}>
                  Cancel
                </Button>
                <Button onClick={correct} disabled={busy || reason.trim().length < 3}>
                  Save correction
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export default function AttendancePage() {
  const me = useMe();
  const [tab, setTab] = useState<'daily' | 'sessions' | 'report'>('daily');
  const [day, setDay] = useState(todayYmd());
  const [mark, setMark] = useState<{ id: string; code: string; name: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [batchId, setBatchId] = useState('');
  const [range, setRange] = useState({ from: `${todayYmd().slice(0, 8)}01`, to: todayYmd() });
  const [rf, setRf] = useState(range);
  const daily = useLoad(() => api<{ data: Daily }>(`/attendance/daily${qs({ date: day })}`).then((r) => r.data), [day]);
  const batches = useLoad(() => api<Paged<Batch>>('/batches?pageSize=100').then((r) => r.data), []);
  const sessions = useLoad(
    () =>
      tab === 'sessions'
        ? api<Paged<SessionRow>>(`/attendance/sessions${qs({ batchId, page, pageSize: 20 })}`)
        : Promise.resolve(null),
    [tab, batchId, page],
  );
  const report = useLoad(
    () =>
      tab === 'report'
        ? api<{ data: Report }>(`/attendance/report${qs({ ...range, batchId })}`).then((r) => r.data)
        : Promise.resolve(null),
    [tab, range.from, range.to, batchId],
  );
  const d = daily.data;

  function exportCsv() {
    const r = report.data;
    if (!r) return;
    if (r.students) {
      downloadCsv(
        `attendance-students-${r.from}-${r.to}`,
        ['Student ID', 'Name', 'Present', 'Late', 'Absent', 'Leave', 'Total', '%'],
        r.students.map((s) => [s.studentCode, s.fullName, s.present, s.late, s.absent, s.excused, s.total, s.pct]),
      );
    } else {
      downloadCsv(
        `attendance-batches-${r.from}-${r.to}`,
        ['Batch', 'Sessions', 'Present', 'Late', 'Absent', 'Leave', '%'],
        r.batches.map((b) => [b.batch.code, b.sessions, b.present, b.late, b.absent, b.excused, b.pct]),
      );
    }
  }

  return (
    <>
      <PageTitle title="Student attendance" />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'daily', label: 'Daily' },
          { key: 'sessions', label: 'Sessions & corrections' },
          { key: 'report', label: 'Report' },
        ]}
      />
      {tab === 'daily' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Date">
              <Input type="date" value={day} max={todayYmd()} onChange={(e) => setDay(e.target.value)} />
            </Field>
          </div>
          {daily.error && <Alert>{daily.error}</Alert>}
          {!d ? (
            <Skeleton rows={5} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Classes on this day"
                  value={String(d.totals.batches)}
                  sub={`${d.totals.marked} marked`}
                />
                <StatCard
                  label="Present + late"
                  value={String(d.totals.present + d.totals.late)}
                  sub={`${d.totals.late} late`}
                />
                <StatCard label="Absent" value={String(d.totals.absent)} />
                <StatCard label="Attendance %" value={pctText(d.totals.pct)} sub="(present + late) / marked" />
              </div>
              <Card title="Batch-wise">
                <Table
                  head={['Batch', 'Students', 'Status', 'Present', 'Late', 'Absent', '%', '']}
                  empty={d.batches.length === 0}
                >
                  {d.batches.map((b) => (
                    <tr key={b.batch.id}>
                      <Td>
                        <Link href={`/batches/${b.batch.id}`} className="text-indigo">
                          {b.batch.code}
                        </Link>{' '}
                        <span className="text-xs text-muted">{b.batch.name}</span>
                      </Td>
                      <Td>{b.enrolled}</Td>
                      <Td>
                        {b.marked ? (
                          <StatusChip status="completed" />
                        ) : b.holiday ? (
                          <span className="text-xs text-muted">Holiday: {b.holiday}</span>
                        ) : !b.classDay ? (
                          <span className="text-xs text-muted" title="No class on this day in the batch timetable">
                            No class{b.classDays.length ? ` (${b.classDays.join(', ')})` : ''}
                          </span>
                        ) : (
                          <span className="text-xs text-warning">Not marked</span>
                        )}
                      </Td>
                      <Td>{b.present}</Td>
                      <Td>{b.late}</Td>
                      <Td>{b.absent}</Td>
                      <Td>{pctText(b.pct)}</Td>
                      <Td className="whitespace-nowrap text-right">
                        {b.sessions.map((s) => (
                          <button key={s.id} className="mr-2 text-xs text-indigo" onClick={() => setOpen(s.id)}>
                            {s.startsAt}
                          </button>
                        ))}
                        {!b.marked && b.classDay && can(me, 'attendance.mark') && (
                          <Button variant="ghost" onClick={() => setMark(b.batch)}>
                            Mark
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
              </Card>
              <Card title={`Absent students (${d.absent.length})`}>
                <Table head={['Student', 'ID', 'Batch']} empty={d.absent.length === 0}>
                  {d.absent.map((a) => (
                    <tr key={`${a.studentId}-${a.batch}`}>
                      <Td>
                        <Link href={`/students/${a.studentId}`} className="text-indigo">
                          {a.fullName}
                        </Link>
                      </Td>
                      <Td className="font-mono text-xs">{a.studentCode}</Td>
                      <Td>{a.batch}</Td>
                    </tr>
                  ))}
                </Table>
              </Card>
            </>
          )}
        </div>
      )}
      {tab !== 'daily' && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Field label="Batch">
            <Select value={batchId} onChange={(e) => (setPage(1), setBatchId(e.target.value))}>
              <option value="">All</option>
              {batches.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
          {tab === 'report' && (
            <>
              <Field label="From">
                <Input type="date" value={rf.from} onChange={(e) => setRf({ ...rf, from: e.target.value })} />
              </Field>
              <Field label="To">
                <Input type="date" value={rf.to} onChange={(e) => setRf({ ...rf, to: e.target.value })} />
              </Field>
              <Button onClick={() => setRange(rf)}>Apply</Button>
              <Button variant="ghost" onClick={exportCsv} disabled={!report.data}>
                CSV export
              </Button>
            </>
          )}
        </div>
      )}
      {tab === 'sessions' && (
        <Card>
          {sessions.error && <Alert>{sessions.error}</Alert>}
          {!sessions.data ? (
            <Skeleton />
          ) : (
            <>
              <Table
                head={['Date', 'Time', 'Batch', 'Present', 'Late', 'Absent', '%', 'Taken by']}
                empty={sessions.data.data.length === 0}
              >
                {sessions.data.data.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-pearl" onClick={() => setOpen(s.id)}>
                    <Td>{date(s.sessionDate)}</Td>
                    <Td>{s.startsAt}</Td>
                    <Td>{s.batch.code}</Td>
                    <Td>{s.summary.present}</Td>
                    <Td>{s.summary.late}</Td>
                    <Td>{s.summary.absent}</Td>
                    <Td>{pctText(s.summary.pct)}</Td>
                    <Td className="text-xs text-muted">{s.takenBy.email ?? s.takenBy.phone}</Td>
                  </tr>
                ))}
              </Table>
              <Pager {...sessions.data.meta} onPage={setPage} />
            </>
          )}
          <p className="mt-3 text-xs text-muted">
            Click a row to make a correction. Every correction saves the old value, the reason and your name in the
            audit log.
          </p>
        </Card>
      )}
      {tab === 'report' && (
        <Card>
          {report.error && <Alert>{report.error}</Alert>}
          {!report.data ? (
            <Skeleton />
          ) : report.data.students ? (
            <Table
              head={['Student', 'Present', 'Late', 'Absent', 'Leave', 'Total', '%']}
              empty={report.data.students.length === 0}
            >
              {report.data.students.map((s) => (
                <tr key={s.userId}>
                  <Td>
                    <Link href={`/students/${s.userId}`} className="text-indigo">
                      {s.fullName}
                    </Link>{' '}
                    <span className="font-mono text-xs text-muted">{s.studentCode}</span>
                  </Td>
                  <Td>{s.present}</Td>
                  <Td>{s.late}</Td>
                  <Td>{s.absent}</Td>
                  <Td>{s.excused}</Td>
                  <Td>{s.total}</Td>
                  <Td className={s.pct != null && s.pct < 75 ? 'font-semibold text-danger' : ''}>{pctText(s.pct)}</Td>
                </tr>
              ))}
            </Table>
          ) : (
            <Table
              head={['Batch', 'Sessions', 'Present', 'Late', 'Absent', '%']}
              empty={report.data.batches.length === 0}
            >
              {report.data.batches.map((b) => (
                <tr key={b.batch.id}>
                  <Td>
                    {b.batch.code} <span className="text-xs text-muted">{b.batch.name}</span>
                  </Td>
                  <Td>{b.sessions}</Td>
                  <Td>{b.present}</Td>
                  <Td>{b.late}</Td>
                  <Td>{b.absent}</Td>
                  <Td>{pctText(b.pct)}</Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-3 text-xs text-muted">
            Select a batch above to see student-wise data. Below 75% is shown in red.
          </p>
        </Card>
      )}
      {mark && (
        <MarkModal
          batch={mark}
          day={day}
          onClose={() => setMark(null)}
          onDone={() => {
            setMark(null);
            daily.reload();
          }}
        />
      )}
      {open && (
        <SessionModal
          id={open}
          onClose={() => {
            setOpen(null);
            daily.reload();
            sessions.reload();
          }}
        />
      )}
    </>
  );
}
