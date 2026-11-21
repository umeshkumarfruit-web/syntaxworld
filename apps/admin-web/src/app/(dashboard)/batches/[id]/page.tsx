'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Empty, Skeleton } from '@/components/ui/overlay';
import { Alert, Card, PageTitle, StatCard, StatusChip, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import type { Batch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type BatchDetail = Batch & {
  startDate: string;
  endDate: string | null;
  schedule: { days?: string[]; start?: string; end?: string } | null;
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

export default function BatchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const b = useLoad(() => api<{ data: BatchDetail }>(`/batches/${id}`).then((r) => r.data), [id]);
  const st = useLoad(() => api<{ data: BatchStudent[] }>(`/batches/${id}/students`).then((r) => r.data), [id]);
  if (b.error) return <Alert>{b.error}</Alert>;
  if (!b.data) return <Skeleton rows={6} />;
  const x = b.data;
  const sch = x.schedule;

  return (
    <>
      <PageTitle title={x.name} />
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
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Active students"
          value={String(x.enrolledCount)}
          sub={x.capacity ? `Capacity ${x.capacity}` : undefined}
        />
        <StatCard label="Courses" value={String(x.courses.length)} sub={x.courses.map((c) => c.code).join(', ')} />
        <StatCard label="Trainers" value={String(x.trainers.length)} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Trainers">
          <Table head={['Trainer', 'Course', 'From', 'To']} empty={x.trainers.length === 0}>
            {x.trainers.map((t) => (
              <tr key={t.assignmentId}>
                <Td>
                  <Link href={`/staff/${t.trainerId}`} className="text-indigo">
                    {t.fullName}
                  </Link>
                </Td>
                <Td>{t.course?.title ?? 'Saare'}</Td>
                <Td>{date(t.fromDate)}</Td>
                <Td>{t.toDate ? date(t.toDate) : '-'}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Card title="Attendance">
          <Empty text="Attendance module abhi nahi bana" hint="Roadmap M7." />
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
    </>
  );
}
