'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Skeleton } from '@/components/ui/overlay';
import { Alert, Button, Card, Input, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { StudentPhoto } from '@/components/student-photo';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, Branch, StaffMember, Student } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Course = { id: string; code: string; title: string };

export default function StudentsPage() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [branchId, setBranchId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [trainerId, setTrainerId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const courses = useLoad(
    () =>
      can(me, 'courses.read')
        ? api<Paged<Course>>('/courses?pageSize=100').then((r) => r.data)
        : Promise.resolve([] as Course[]),
    [],
  );
  const batches = useLoad(
    () => api<Paged<Batch>>(`/batches${qs({ branchId, pageSize: 100 })}`).then((r) => r.data),
    [branchId],
  );
  const trainers = useLoad(
    () =>
      can(me, 'staff.read')
        ? api<Paged<StaffMember>>(`/staff${qs({ branchId, staffType: 'trainer', pageSize: 100 })}`).then((r) => r.data)
        : Promise.resolve([] as StaffMember[]),
    [branchId],
  );
  const list = useLoad(
    () =>
      api<Paged<Student>>(
        `/students${qs({ q: search, branchId, batchId, courseId, trainerId, status, page, pageSize: 20 })}`,
      ),
    [search, branchId, batchId, courseId, trainerId, status, page],
  );
  const reset = () => setPage(1);

  return (
    <>
      <PageTitle
        title="Students"
        action={
          can(me, 'students.create') && (
            <Link href="/students/new">
              <Button>+ New admission</Button>
            </Link>
          )
        }
      />
      <Card>
        <form
          className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7"
          onSubmit={(e) => {
            e.preventDefault();
            reset();
            setSearch(q.trim());
          }}
        >
          <Input
            className="lg:col-span-2"
            placeholder="Name, student ID or phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Select
            value={branchId}
            onChange={(e) => (reset(), setBatchId(''), setTrainerId(''), setBranchId(e.target.value))}
            aria-label="Branch"
          >
            <option value="">All branches</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
          <Select value={batchId} onChange={(e) => (reset(), setBatchId(e.target.value))} aria-label="Batch">
            <option value="">All batches</option>
            {batches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} · {b.name}
              </option>
            ))}
          </Select>
          <Select value={courseId} onChange={(e) => (reset(), setCourseId(e.target.value))} aria-label="Course">
            <option value="">All courses</option>
            {courses.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} · {c.title}
              </option>
            ))}
          </Select>
          {can(me, 'staff.read') && (
            <Select value={trainerId} onChange={(e) => (reset(), setTrainerId(e.target.value))} aria-label="Trainer">
              <option value="">All trainers</option>
              {trainers.data?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName} · {t.employeeCode}
                </option>
              ))}
            </Select>
          )}
          <div className="flex gap-2">
            <Select value={status} onChange={(e) => (reset(), setStatus(e.target.value))} aria-label="Status">
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
            <Button variant="ghost" type="submit">
              Search
            </Button>
          </div>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? (
          <Skeleton />
        ) : (
          <Table
            head={['Student', 'ID', 'Branch', 'Contact', 'Account', 'Registered']}
            empty={list.data?.data.length === 0}
          >
            {list.data?.data.map((s) => (
              <tr key={s.id}>
                <Td>
                  <div className="flex items-center gap-3">
                    <StudentPhoto fileId={s.photoFileId} name={s.fullName} />
                    <Link className="font-medium text-indigo" href={`/students/${s.id}`}>
                      {s.fullName}
                    </Link>
                  </div>
                </Td>
                <Td className="font-mono text-xs">{s.studentCode}</Td>
                <Td>{s.homeBranch?.code}</Td>
                <Td className="text-muted">{s.phone ?? s.email ?? '-'}</Td>
                <Td>
                  <StatusChip status={s.status} />
                </Td>
                <Td>{date(s.createdAt)}</Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>
    </>
  );
}
