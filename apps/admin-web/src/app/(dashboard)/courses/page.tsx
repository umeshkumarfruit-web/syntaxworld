'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CourseModal, type CourseForm } from '@/components/academic-forms';
import { FeePlansModal } from '@/components/fee-plans-modal';
import { Skeleton } from '@/components/ui/overlay';
import { Alert, Button, Card, Input, Money, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import type { Academic } from '@/lib/reports';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

type Course = {
  id: string;
  code: string;
  title: string;
  baseFee: string;
  durationDays: number | null;
  status: string;
  branchId: string | null;
  branch: { id: string; code: string; name: string } | null;
  modules: { id: string }[];
};

export default function CoursesPage() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState<CourseForm | null>(null);
  const [feeOf, setFeeOf] = useState<Course | null>(null);
  const list = useLoad(
    () => api<Paged<Course>>(`/courses${qs({ q: search, status, page, pageSize: 20 })}`),
    [search, status, page],
  );
  // Har course ke batches/enrollments ki ginti backend report se
  const stats = useLoad(
    () =>
      can(me, 'reports.academic')
        ? api<{ data: Academic }>('/reports/academic').then((r) => r.data)
        : Promise.resolve(null),
    [],
  );
  const statOf = (id: string) => stats.data?.courses.find((c) => c.id === id);

  return (
    <>
      <PageTitle
        title="Courses"
        action={
          can(me, 'courses.create') && (
            <Button
              onClick={() =>
                setForm({
                  code: '',
                  title: '',
                  description: '',
                  baseFee: '',
                  durationDays: '',
                  status: 'draft',
                  branchId: '',
                })
              }
            >
              New course
            </Button>
          )
        }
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
          <Input className="max-w-xs" placeholder="Title or code" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="max-w-40" value={status} onChange={(e) => (setPage(1), setStatus(e.target.value))}>
            <option value="">All statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </Select>
          <Button variant="ghost" type="submit">
            Search
          </Button>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? (
          <Skeleton />
        ) : (
          <Table
            head={[
              'Code',
              'Course',
              'Branch',
              'Base fee',
              'Duration',
              'Modules',
              'Batches',
              'Active students',
              'Status',
              '',
            ]}
            empty={list.data?.data.length === 0}
          >
            {list.data?.data.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono text-xs">{c.code}</Td>
                <Td>
                  <Link href={`/batches?courseId=${c.id}`} className="font-medium text-indigo">
                    {c.title}
                  </Link>
                </Td>
                <Td className="text-xs">
                  {c.branch ? `${c.branch.code} only` : <span className="text-muted">All branches</span>}
                </Td>
                <Td>
                  <Money v={c.baseFee} />
                </Td>
                <Td>{c.durationDays ? `${c.durationDays} days` : '-'}</Td>
                <Td>{c.modules.length}</Td>
                <Td>{statOf(c.id)?.batches ?? '-'}</Td>
                <Td>{statOf(c.id)?.activeEnrollments ?? '-'}</Td>
                <Td>
                  <StatusChip status={c.status} />
                </Td>
                <Td className="space-x-3 whitespace-nowrap">
                  {can(me, 'fees.plans.read') && (
                    <button className="text-xs text-indigo" onClick={() => setFeeOf(c)}>
                      Fee plans / EMI
                    </button>
                  )}
                  {can(me, 'courses.update') && (me.branchScope === 'all' || c.branchId) && (
                    <button
                      className="text-xs text-indigo"
                      onClick={() =>
                        setForm({
                          id: c.id,
                          code: c.code,
                          title: c.title,
                          description: '',
                          baseFee: c.baseFee,
                          durationDays: c.durationDays ? String(c.durationDays) : '',
                          status: c.status,
                          branchId: c.branchId ?? '',
                        })
                      }
                    >
                      Edit
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
        <p className="mt-3 text-xs text-muted">
          A course for one branch is shown only in that branch (admin panel and student app). Courses for all branches
          can be changed only by the Super Admin.
        </p>
      </Card>
      {feeOf && (
        <FeePlansModal
          course={feeOf}
          canManage={can(me, 'fees.plans.manage') && (me.branchScope === 'all' || !!feeOf.branchId)}
          onClose={() => setFeeOf(null)}
        />
      )}
      {form && (
        <CourseModal
          initial={form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            list.reload();
          }}
        />
      )}
    </>
  );
}
