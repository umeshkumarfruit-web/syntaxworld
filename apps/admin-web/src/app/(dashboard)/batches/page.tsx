'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { BatchModal, emptyBatch } from '@/components/academic-forms';
import { Skeleton } from '@/components/ui/overlay';
import { Alert, Button, Card, Input, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type BatchRow = Batch & { startDate: string; endDate: string | null };

function BatchList() {
  const sp = useSearchParams();
  const courseId = sp.get('courseId') ?? '';
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const me = useMe();
  const router = useRouter();
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(
    () => api<Paged<BatchRow>>(`/batches${qs({ q: search, branchId, status, courseId, page, pageSize: 20 })}`),
    [search, branchId, status, courseId, page],
  );

  return (
    <>
      <PageTitle
        title="Batches"
        action={can(me, 'batches.create') && <Button onClick={() => setCreating(true)}>New batch</Button>}
      />
      <Card>
        <form
          className="mb-4 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          <Input className="max-w-xs" placeholder="Name or code" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="max-w-48" value={branchId} onChange={(e) => (setPage(1), setBranchId(e.target.value))}>
            <option value="">All branches</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
          <Select className="max-w-40" value={status} onChange={(e) => (setPage(1), setStatus(e.target.value))}>
            <option value="">All statuses</option>
            <option value="upcoming">Upcoming</option>
            <option value="running">Running</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Button variant="ghost" type="submit">
            Search
          </Button>
          {courseId && (
            <Link href="/batches" className="self-center text-sm text-indigo">
              Course filter hatayein
            </Link>
          )}
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? (
          <Skeleton />
        ) : (
          <Table
            head={['Batch', 'Branch', 'Courses', 'Start', 'Students', 'Status']}
            empty={list.data?.data.length === 0}
          >
            {list.data?.data.map((b) => (
              <tr key={b.id}>
                <Td>
                  <Link href={`/batches/${b.id}`} className="font-medium text-indigo">
                    {b.name}
                  </Link>
                  <div className="font-mono text-xs text-muted">{b.code}</div>
                </Td>
                <Td>{b.branch.code}</Td>
                <Td className="text-xs">{b.courses.map((c) => c.code).join(', ')}</Td>
                <Td>{date(b.startDate)}</Td>
                <Td>
                  {b.enrolledCount}
                  {b.capacity ? ` / ${b.capacity}` : ''}
                </Td>
                <Td>
                  <StatusChip status={b.status} />
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>
      {creating && (
        <BatchModal
          initial={{
            ...emptyBatch(),
            branchId: branches.data?.length === 1 ? branches.data[0].id : '',
            courseIds: courseId ? [courseId] : [],
          }}
          onClose={() => setCreating(false)}
          onSaved={(id) => router.push(`/batches/${id}`)}
        />
      )}
    </>
  );
}

export default function BatchesPage() {
  return (
    <Suspense>
      <BatchList />
    </Suspense>
  );
}
