'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Empty, Skeleton } from '@/components/ui/overlay';
import { Alert, Card, Money, PageTitle, StatusChip, Table, Td } from '@/components/ui';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { FeeAccountDetail } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type StudentDetail = {
  id: string;
  studentCode: string;
  fullName: string;
  dob: string | null;
  gender: string | null;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
  homeBranch: { id: string; code: string; name: string };
  batches: { id: string; code: string; name: string; enrollmentId: string }[];
  guardians?: {
    id: string;
    name: string;
    phone: string;
    relation: string;
    isPrimary: boolean;
  }[];
  documents?: { id: string; docType: string; verifyStatus: string }[];
};

export default function StudentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const s = useLoad(() => api<{ data: StudentDetail }>(`/students/${id}`).then((r) => r.data), [id]);
  const fees = useLoad(
    () =>
      can(me, 'fees.read')
        ? api<{ data: FeeAccountDetail[] }>(`/students/${id}/fees`).then((r) => r.data)
        : Promise.resolve(null),
    [id],
  );
  if (s.error) return <Alert>{s.error}</Alert>;
  if (!s.data) return <Skeleton rows={6} />;
  const st = s.data;

  return (
    <>
      <PageTitle title={st.fullName} />
      <div className="mb-6 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span className="font-mono">{st.studentCode}</span>
        <StatusChip status={st.status} />
        <span>
          {st.homeBranch.code} · {st.homeBranch.name}
        </span>
        <span>Registered: {date(st.createdAt)}</span>
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Profile">
          <dl className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Phone</dt>
            <dd>{st.phone ?? '-'}</dd>
            <dt className="text-muted">Email</dt>
            <dd>{st.email ?? '-'}</dd>
            <dt className="text-muted">Date of birth</dt>
            <dd>{date(st.dob)}</dd>
            <dt className="text-muted">Gender</dt>
            <dd className="capitalize">{st.gender ?? '-'}</dd>
            <dt className="text-muted">Address</dt>
            <dd>{st.address ?? '-'}</dd>
            <dt className="text-muted">Last app login</dt>
            <dd>{st.lastLoginAt ? date(st.lastLoginAt) : 'Kabhi nahi'}</dd>
          </dl>
          {!!st.guardians?.length && (
            <div className="mt-4 border-t border-line pt-3 text-sm">
              <div className="mb-1 font-medium">Guardians</div>
              {st.guardians.map((g) => (
                <div key={g.id} className="text-muted">
                  {g.name} ({g.relation}) · {g.phone} {g.isPrimary && '· primary'}
                </div>
              ))}
            </div>
          )}
          {st.documents !== undefined && (
            <p className="mt-3 text-xs text-muted">
              Documents: {st.documents.length} (files sirf authorised staff khol sakte hain)
            </p>
          )}
        </Card>
        <Card title="Enrollment summary">
          {st.batches.length === 0 ? (
            <Empty text="Koi active enrollment nahi" />
          ) : (
            <Table head={['Batch', 'Code']}>
              {st.batches.map((b) => (
                <tr key={b.enrollmentId}>
                  <Td>
                    <Link href={`/batches/${b.id}`} className="text-indigo">
                      {b.name}
                    </Link>
                  </Td>
                  <Td className="font-mono text-xs">{b.code}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
        <Card title="Attendance summary">
          <Empty text="Attendance module abhi nahi bana" hint="Roadmap M7 ke baad yahan dikhega." />
        </Card>
        {fees.data && (
          <Card title="Fee summary">
            <Table head={['Batch', 'Net', 'Paid', 'Baaki', 'Status', '']} empty={fees.data.length === 0}>
              {fees.data.map((a) => (
                <tr key={a.id}>
                  <Td>{a.batch?.name}</Td>
                  <Td>
                    <Money v={a.netAmount} />
                  </Td>
                  <Td>
                    <Money v={a.paidAmount} />
                  </Td>
                  <Td>
                    <Money v={a.balanceAmount} />
                  </Td>
                  <Td>
                    <StatusChip status={a.status} />
                  </Td>
                  <Td>
                    <Link href={`/fees/${a.id}`} className="text-indigo">
                      Kholein
                    </Link>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
      </div>
    </>
  );
}
