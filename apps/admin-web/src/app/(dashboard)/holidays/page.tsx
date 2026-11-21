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
      toast('Holiday jud gayi');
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
      toast('Holiday hata di');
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
          <Field label="Is tareekh se">
            <Input className="mb-4 max-w-48" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          {list.error && <Alert>{list.error}</Alert>}
          {!list.data ? (
            <Skeleton />
          ) : (
            <Table head={['Din', 'Holiday', 'Branch', '']} empty={list.data.length === 0}>
              {list.data.map((h) => (
                <tr key={h.id} className={h.holidayDate < ymd() ? 'opacity-60' : ''}>
                  <Td>{date(h.holidayDate)}</Td>
                  <Td className="font-medium">{h.title}</Td>
                  <Td>{h.branch ? h.branch.code : 'Saari branches'}</Td>
                  <Td className="text-right">
                    {canEdit(h) && (
                      <button className="text-xs text-danger" onClick={() => setDel(h)}>
                        Hatayein
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-3 text-xs text-muted">
            Holiday ke din attendance nahi lagti; staff report mein yeh working day nahi ginta.
          </p>
        </Card>
        <Card title="Nayi holiday">
          <form onSubmit={add} className="space-y-3">
            <Field label="Din">
              <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required />
            </Field>
            <Field label="Naam">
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
                {isSA ? <option value="">Saari branches</option> : <option value="">Chunein</option>}
                {branches.data?.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              Jodein
            </Button>
          </form>
        </Card>
      </div>
      <ConfirmDialog
        open={!!del}
        title="Holiday hatayein?"
        message={`${del?.title} (${del ? date(del.holidayDate) : ''}) hat jayegi. Yeh audit log mein rahega.`}
        danger
        busy={busy}
        onConfirm={remove}
        onClose={() => setDel(null)}
      />
    </>
  );
}
