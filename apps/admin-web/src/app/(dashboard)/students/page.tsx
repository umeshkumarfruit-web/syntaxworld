'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Alert, Button, Card, Input, PageTitle, Pager, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Student } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export default function StudentsPage() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const list = useLoad(
    () => api<Paged<Student>>(`/students${qs({ q: search, page, pageSize: 20 })}`),
    [search, page],
  );

  return (
    <>
      <PageTitle
        title="Students"
        action={
          can(me, 'students.create') && (
            <Link href="/students/new">
              <Button>+ Naya admission</Button>
            </Link>
          )
        }
      />
      <Card>
        <form
          className="mb-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setSearch(q.trim());
          }}
        >
          <Input placeholder="Naam, student ID ya phone" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button variant="ghost" type="submit">
            Search
          </Button>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        <Table head={['Student', 'ID', 'Branch', 'Contact', 'Status', 'Joined']} empty={list.data?.data.length === 0}>
          {list.data?.data.map((s) => (
            <tr key={s.id}>
              <Td>
                <Link className="font-medium text-indigo" href={`/fees?studentId=${s.id}`}>
                  {s.fullName}
                </Link>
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
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>
    </>
  );
}
