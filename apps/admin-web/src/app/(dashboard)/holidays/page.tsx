'use client';

import { type FormEvent, useState } from 'react';
import { ConfirmDialog, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Holiday = {
  id: string;
  holidayDate: string;
  title: string;
  branch: { id: string; code: string; name: string } | null;
};
const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function HolidaysPage() {
  const me = useMe();
  const toast = useToast();
  const isSA = me.branchScope === 'all';
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(() => api<{ data: Holiday[] }>(`/holidays${qs({ from })}`).then((r) => r.data), [from]);
  const [f, setF] = useState({ date: '', title: '', branchId: '' });
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<Holiday | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/holidays', {
        method: 'POST',
        body: { date: f.date, title: f.title.trim(), ...(f.branchId ? { branchId: f.branchId } : {}) },
      });
      toast('Holiday added');
      setF({ ...f, date: '', title: '' });
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!del) return;
    setBusy(true);
    try {
      await api(`/holidays/${del.id}`, { method: 'DELETE' });
      toast('Holiday deleted');
      setDel(null);
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  const canEdit = (h: Holiday) =>
    isSA || (h.branch !== null && me.branchScope !== 'all' && me.branchScope.includes(h.branch.id));

  return (
    <>
      <PageTitle title="Holidays" />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <Card title="Holiday list">
          <Field label="From date">
            <Input className="mb-4 max-w-48" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          {list.error && <Alert>{list.error}</Alert>}
          {!list.data ? (
            <Skeleton />
          ) : (
            <Table head={['Date', 'Holiday', 'Branch', '']} empty={list.data.length === 0}>
              {list.data.map((h) => (
                <tr key={h.id} className={h.holidayDate < ymd() ? 'opacity-60' : ''}>
                  <Td>{date(h.holidayDate)}</Td>
                  <Td className="font-medium">{h.title}</Td>
                  <Td>{h.branch ? h.branch.code : 'All branches'}</Td>
                  <Td className="text-right">
                    {canEdit(h) && (
                      <button className="text-xs text-danger" onClick={() => setDel(h)}>
                        Remove
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-3 text-xs text-muted">
            Attendance cannot be marked on a holiday; it is not counted as a working day in staff reports.
          </p>
        </Card>
        <Card title="New holiday">
          <form onSubmit={add} className="space-y-3">
            <Field label="Date">
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            <Field label="Name">
              <Input
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
                required
                minLength={2}
                maxLength={120}
              />
            </Field>
            <Field label="Branch">
              <Select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} required={!isSA}>
                {isSA ? <option value="">All branches</option> : <option value="">Select</option>}
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              Add
            </Button>
          </form>
        </Card>
      </div>
      <ConfirmDialog
        open={!!del}
        title="Delete holiday?"
        message={`${del?.title} (${del ? date(del.holidayDate) : ''}) will be deleted. This stays in the audit log.`}
        danger
        busy={busy}
        onConfirm={remove}
        onClose={() => setDel(null)}
      />
    </>
  );
}
