'use client';

import { Fragment, useState } from 'react';
import { Alert, Pager, Table, Td } from '@/components/ui';
import { Skeleton } from '@/components/ui/overlay';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useLoad } from '@/lib/use-load';

export type AuditRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  branch: { id: string; code: string; name: string } | null;
  actor: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
  } | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
  createdAt: string;
};

/** Audit log table (backend redacted metadata dikhata hai). filters backend ke query params. */
export function ActivityList({
  filters,
  pageSize = 15,
}: {
  filters: Record<string, string | undefined>;
  pageSize?: number;
}) {
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const key = JSON.stringify(filters);
  const list = useLoad(() => api<Paged<AuditRow>>(`/audit-logs${qs({ ...filters, page, pageSize })}`), [key, page]);
  if (list.loading && !list.data) return <Skeleton />;
  return (
    <>
      {list.error && <Alert>{list.error}</Alert>}
      <Table head={['When', 'Who', 'Action', 'Record', 'Branch', '']} empty={list.data?.data.length === 0}>
        {list.data?.data.map((r) => (
          <Fragment key={r.id}>
            <tr>
              <Td className="whitespace-nowrap text-xs">{dateTime(r.createdAt)}</Td>
              <Td>
                {r.actor ? (
                  <>
                    <div className="font-medium">{r.actor.name ?? r.actor.email ?? r.actor.phone}</div>
                    {r.actor.name && <div className="text-xs text-muted">{r.actor.email ?? r.actor.phone}</div>}
                  </>
                ) : (
                  <span className="text-muted">System</span>
                )}
              </Td>
              <Td className="font-mono text-xs">{r.action}</Td>
              <Td className="text-xs">
                {r.entityType}
                {r.entityId && <div className="max-w-40 truncate font-mono text-muted">{r.entityId}</div>}
              </Td>
              <Td>{r.branch?.code ?? '-'}</Td>
              <Td>
                {(r.before != null || r.after != null) && (
                  <button className="text-xs text-indigo" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {open === r.id ? 'Chhupayein' : 'Details'}
                  </button>
                )}
              </Td>
            </tr>
            {open === r.id && (
              <tr>
                <td colSpan={6} className="bg-pearl px-3 py-2">
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">
                    {JSON.stringify({ before: r.before, after: r.after }, null, 2)}
                  </pre>
                </td>
              </tr>
            )}
          </Fragment>
        ))}
      </Table>
      {list.data && <Pager {...list.data.meta} onPage={setPage} />}
    </>
  );
}
