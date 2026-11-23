'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BatchModal, type BatchForm } from '@/components/academic-forms';
import { ConfirmDialog, Empty, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, StaffMember } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type BatchDetail = Batch & {
  startDate: string;
  endDate: string | null;
  schedule: { days?: string[]; start?: string; end?: string } | null;
  onlineAdmission?: boolean;
  onlineFeePlan?: { id: string; name: string; totalAmount: string } | null;
  trainers: {
    assignmentId: string;
    trainerId: string;
    fullName: string;
    course: { id: string; title: string } | null;
    fromDate: string;
    toDate: string | null;
  }[];
};
type BatchStudent = {
  enrollmentId: string;
  enrolledOn: string;
  id: string;
  studentCode: string;
  fullName: string;
  phone?: string | null;
};
type Pct = { present: number; absent: number; late: number; excused: number; total: number; pct: number | null };
type Report = {
  batches: (Pct & { sessions: number })[];
  students?: (Pct & { userId: string; studentCode: string; fullName: string })[];
};

export default function BatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const toast = useToast();
  const b = useLoad(() => api<{ data: BatchDetail }>(`/batches/${id}`).then((r) => r.data), [id]);
  const st = useLoad(() => api<{ data: BatchStudent[] }>(`/batches/${id}/students`).then((r) => r.data), [id]);
  const startDate = b.data?.startDate?.slice(0, 10);
  const att = useLoad(
    () =>
      can(me, 'attendance.read') && startDate
        ? api<{ data: Report }>(`/attendance/report${qs({ batchId: id, from: startDate })}`).then((r) => r.data)
        : Promise.resolve(null),
    [id, startDate],
  );
  const [edit, setEdit] = useState<BatchForm | null>(null);
  const [assign, setAssign] = useState(false);
  const [af, setAf] = useState({ trainerId: '', courseId: '', fromDate: '' });
  const [remove, setRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const trainers = useLoad(
    () =>
      assign && b.data
        ? api<Paged<StaffMember>>(
            `/staff${qs({ staffType: 'trainer', branchId: b.data.branch.id, status: 'active', pageSize: 100 })}`,
          ).then((r) => r.data)
        : Promise.resolve([] as StaffMember[]),
    [assign, b.data?.branch.id],
  );

  if (b.error) return <Alert>{b.error}</Alert>;
  if (!b.data) return <Skeleton rows={6} />;
  const x = b.data;
  const sch = x.schedule;
  const current = x.trainers.filter((t) => !t.toDate);
  const sum = att.data?.batches[0];

  const run = async (fn: () => Promise<unknown>, ok: string, after: () => void) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      after();
      b.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle
        title={x.name}
        action={
          <div className="flex gap-2">
            {can(me, 'batches.assign_trainer') && (
              <Button variant="ghost" onClick={() => setAssign(true)}>
                Assign trainer
              </Button>
            )}
            {can(me, 'batches.update') && (
              <Button
                onClick={() =>
                  setEdit({
                    id: x.id,
                    branchId: x.branch.id,
                    code: x.code,
                    name: x.name,
                    startDate: x.startDate.slice(0, 10),
                    endDate: x.endDate?.slice(0, 10) ?? '',
                    capacity: x.capacity ? String(x.capacity) : '',
                    days: sch?.days ?? [],
                    start: sch?.start ?? '',
                    end: sch?.end ?? '',
                    status: x.status,
                    courseIds: x.courses.map((c) => c.id),
                    onlineAdmission: x.onlineAdmission ?? false,
                    onlineFeePlanId: x.onlineFeePlan?.id ?? '',
                  })
                }
              >
                Edit
              </Button>
            )}
          </div>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="font-mono">{x.code}</span>
        <StatusChip status={x.status} />
        <span>
          {x.branch.code} · {x.branch.name}
        </span>
        <span>
          {date(x.startDate)} → {x.endDate ? date(x.endDate) : 'open'}
        </span>
        {sch?.days && (
          <span>
            {sch.days.join(', ')} · {sch.start}–{sch.end}
          </span>
        )}
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active students"
          value={String(x.enrolledCount)}
          sub={x.capacity ? `Capacity ${x.capacity}` : undefined}
        />
        <StatCard label="Courses" value={String(x.courses.length)} sub={x.courses.map((c) => c.code).join(', ')} />
        <StatCard
          label="Trainers"
          value={String(current.length)}
          sub={current.map((t) => t.fullName).join(', ') || undefined}
        />
        <StatCard
          label="Attendance %"
          value={sum?.pct != null ? `${sum.pct}%` : '-'}
          sub={sum ? `${sum.sessions} sessions (since start)` : undefined}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Trainers">
          <Table head={['Trainer', 'Course', 'From', 'To', '']} empty={x.trainers.length === 0}>
            {x.trainers.map((t) => (
              <tr key={t.assignmentId} className={t.toDate ? 'opacity-60' : ''}>
                <Td>
                  <Link href={`/staff/${t.trainerId}`} className="text-indigo">
                    {t.fullName}
                  </Link>
                </Td>
                <Td>{t.course?.title ?? 'All'}</Td>
                <Td>{date(t.fromDate)}</Td>
                <Td>{t.toDate ? date(t.toDate) : '-'}</Td>
                <Td>
                  {!t.toDate && can(me, 'batches.assign_trainer') && (
                    <button className="text-xs text-danger" onClick={() => setRemove(t.assignmentId)}>
                      Remove
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card
          title="Attendance (student-wise)"
          action={
            can(me, 'attendance.read') && (
              <Link href="/attendance" className="text-sm text-indigo">
                Attendance page
              </Link>
            )
          }
        >
          {!can(me, 'attendance.read') ? (
            <Empty text="No permission" />
          ) : !att.data ? (
            <Skeleton />
          ) : !att.data.students?.length || !sum?.sessions ? (
            <Empty text="No attendance marked for this batch yet" />
          ) : (
            <Table head={['Student', 'Present', 'Late', 'Absent', '%']}>
              {att.data.students.map((s) => (
                <tr key={s.userId}>
                  <Td>{s.fullName}</Td>
                  <Td>{s.present}</Td>
                  <Td>{s.late}</Td>
                  <Td>{s.absent}</Td>
                  <Td className={s.pct != null && s.pct < 75 ? 'font-semibold text-danger' : ''}>
                    {s.pct == null ? '-' : `${s.pct}%`}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Students">
          {st.error && <Alert>{st.error}</Alert>}
          <Table head={['Student', 'ID', 'Enrolled']} empty={st.data?.length === 0}>
            {st.data?.map((s) => (
              <tr key={s.enrollmentId}>
                <Td>
                  <Link href={`/students/${s.id}`} className="text-indigo">
                    {s.fullName}
                  </Link>
                </Td>
                <Td className="font-mono text-xs">{s.studentCode}</Td>
                <Td>{date(s.enrolledOn)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>

      {edit && (
        <BatchModal
          initial={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            b.reload();
          }}
        />
      )}
      <Modal open={assign} title="Assign trainer" onClose={() => setAssign(false)}>
        <div className="space-y-3">
          <Field label={`Trainer (${x.branch.code} branch only)`}>
            <Select value={af.trainerId} onChange={(e) => setAf({ ...af, trainerId: e.target.value })}>
              <option value="">Select</option>
              {trainers.data
                ?.filter((t) => !current.some((c) => c.trainerId === t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.employeeCode}){t.subjects ? ` · ${t.subjects}` : ''}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Course (optional)">
            <Select value={af.courseId} onChange={(e) => setAf({ ...af, courseId: e.target.value })}>
              <option value="">All courses</option>
              {x.courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From date (optional)">
            <Input type="date" value={af.fromDate} onChange={(e) => setAf({ ...af, fromDate: e.target.value })} />
          </Field>
          {trainers.data?.length === 0 && !trainers.loading && <Alert>No active trainers in this branch.</Alert>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setAssign(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy || !af.trainerId}
              onClick={() =>
                run(
                  () =>
                    api(`/batches/${id}/trainers`, {
                      method: 'POST',
                      body: {
                        trainerId: af.trainerId,
                        ...(af.courseId ? { courseId: af.courseId } : {}),
                        ...(af.fromDate ? { fromDate: af.fromDate } : {}),
                      },
                    }),
                  'Trainer assigned',
                  () => {
                    setAssign(false);
                    setAf({ trainerId: '', courseId: '', fromDate: '' });
                  },
                )
              }
            >
              Assign
            </Button>
          </div>
        </div>
      </Modal>
      <ConfirmDialog
        open={!!remove}
        title="Remove trainer?"
        message="The assignment ends today; past history is kept."
        danger
        busy={busy}
        onClose={() => setRemove(null)}
        onConfirm={() =>
          run(
            () => api(`/batches/${id}/trainers/${remove}`, { method: 'DELETE' }),
            'Trainer removed',
            () => setRemove(null),
          )
        }
      />
    </>
  );
}
