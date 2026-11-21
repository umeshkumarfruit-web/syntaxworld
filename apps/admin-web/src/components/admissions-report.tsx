'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Skeleton } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, Pager, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { date } from '@/lib/format';
import { useLoad } from '@/lib/use-load';

type Row = {
  id: string;
  studentCode: string;
  fullName: string;
  phone?: string | null;
  status: string;
  createdAt: string;
  homeBranch: { code: string };
  batches: { code: string }[];
};

/** Admissions report: date range + search + pagination + CSV (sab backend se). */
export function AdmissionsReport({ initialFrom, initialTo }: { initialFrom: string; initialTo: string }) {
  const [f, setF] = useState({ from: initialFrom, to: initialTo, q: '' });
  const [applied, setApplied] = useState(f);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const list = useLoad(() => api<Paged<Row>>(`/students${qs({ ...applied, page, pageSize: 20 })}`), [applied, page]);

  async function exportAll() {
    setBusy(true);
    try {
      const rows: Row[] = [];
      for (let p = 1; p <= 50; p++) {
        const r = await api<Paged<Row>>(`/students${qs({ ...applied, page: p, pageSize: 100 })}`);
        rows.push(...r.data);
        if (rows.length >= r.meta.total || r.data.length === 0) break;
      }
      downloadCsv(
        `admissions-${applied.from}-${applied.to}`,
        ['Student ID', 'Naam', 'Branch', 'Batches', 'Status', 'Admission date'],
        rows.map((r) => [
          r.studentCode,
          r.fullName,
          r.homeBranch.code,
          r.batches.map((b) => b.code).join(' '),
          r.status,
          r.createdAt.slice(0, 10),
        ]),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      action={
        <Button variant="ghost" onClick={exportAll} disabled={busy || !list.data}>
          {busy ? 'Ban raha hai...' : 'CSV (saare)'}
        </Button>
      }
    >
      <form
        className="mb-4 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setApplied(f);
        }}
      >
        <Field label="From">
          <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </Field>
        <Field label="To">
          <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </Field>
        <Field label="Search">
          <Input value={f.q} placeholder="Naam / ID / phone" onChange={(e) => setF({ ...f, q: e.target.value })} />
        </Field>
        <Button type="submit">Dikhayein</Button>
      </form>
      {list.error && <Alert>{list.error}</Alert>}
      {!list.data ? (
        <Skeleton />
      ) : (
        <>
          <p className="mb-2 text-sm text-muted">Kul admissions: {list.data.meta.total}</p>
          <Table head={['Student', 'ID', 'Branch', 'Batches', 'Status', 'Date']} empty={list.data.data.length === 0}>
            {list.data.data.map((r) => (
              <tr key={r.id}>
                <Td>
                  <Link href={`/students/${r.id}`} className="text-indigo">
                    {r.fullName}
                  </Link>
                </Td>
                <Td className="font-mono text-xs">{r.studentCode}</Td>
                <Td>{r.homeBranch.code}</Td>
                <Td className="text-xs">{r.batches.map((b) => b.code).join(', ') || '-'}</Td>
                <Td>
                  <StatusChip status={r.status} />
                </Td>
                <Td>{date(r.createdAt)}</Td>
              </tr>
            ))}
          </Table>
          <Pager {...list.data.meta} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
