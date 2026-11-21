'use client';

import { type FormEvent, useState } from 'react';
import { ConfirmDialog, Modal, Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Pager, Select, StatusChip } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Batch, Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Ann = {
  id: string;
  scope: 'institute' | 'branch' | 'batch';
  audience: 'all' | 'students' | 'staff';
  title: string;
  body: string;
  publishAt: string;
  published: boolean;
  canManage: boolean;
  branch: { code: string } | null;
  batch: { code: string; name: string } | null;
  createdBy: { email: string | null; phone: string | null };
};

const AUD: Record<string, string> = { all: 'Sab', students: 'Students', staff: 'Staff / trainers' };

export default function AnnouncementsPage() {
  const me = useMe();
  const toast = useToast();
  const isSA = me.branchScope === 'all';
  const [tab, setTab] = useState<'published' | 'scheduled'>('published');
  const [page, setPage] = useState(1);
  const [f, setF] = useState({
    title: '',
    body: '',
    scope: 'branch',
    branchId: '',
    batchId: '',
    audience: 'all',
    publishAt: '',
  });
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Ann | null>(null);
  const [del, setDel] = useState<Ann | null>(null);
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const batches = useLoad(() => api<Paged<Batch>>('/batches?status=running&pageSize=100').then((r) => r.data), []);
  const list = useLoad(() => api<Paged<Ann>>(`/announcements${qs({ status: tab, page, pageSize: 10 })}`), [tab, page]);

  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ data: { notified: number; published: boolean } }>('/announcements', {
        method: 'POST',
        body: {
          title: f.title.trim(),
          body: f.body.trim(),
          scope: f.scope,
          audience: f.audience,
          ...(f.scope === 'branch' ? { branchId: f.branchId } : {}),
          ...(f.scope === 'batch' ? { batchId: f.batchId } : {}),
          ...(f.publishAt ? { publishAt: new Date(f.publishAt).toISOString() } : {}),
        },
      });
      toast(
        r.data.published ? `Publish ho gaya · ${r.data.notified} logon ko in-app notification` : 'Schedule ho gaya',
      );
      setF({ ...f, title: '', body: '', publishAt: '' });
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit() {
    if (!edit) return;
    setBusy(true);
    try {
      await api(`/announcements/${edit.id}`, { method: 'PATCH', body: { title: edit.title, body: edit.body } });
      toast('Update ho gaya');
      setEdit(null);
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
      await api(`/announcements/${del.id}`, { method: 'DELETE' });
      toast('Hata diya');
      setDel(null);
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Announcements" />
      <div className="grid gap-6 xl:grid-cols-[1fr_400px]">
        <div>
          <Tabs
            value={tab}
            onChange={(k) => (setPage(1), setTab(k))}
            tabs={[
              { key: 'published', label: 'Published' },
              { key: 'scheduled', label: 'Scheduled' },
            ]}
          />
          <Card>
            {list.error && <Alert>{list.error}</Alert>}
            {!list.data ? (
              <Skeleton />
            ) : list.data.data.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">Koi announcement nahi</p>
            ) : (
              <ul className="divide-y divide-line">
                {list.data.data.map((a) => (
                  <li key={a.id} className="py-3">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{a.title}</span>
                      <span className="rounded bg-pearl px-1.5 text-[10px] uppercase text-muted">
                        {a.scope === 'institute'
                          ? 'Institute'
                          : a.scope === 'branch'
                            ? `Branch ${a.branch?.code}`
                            : `Batch ${a.batch?.code}`}
                      </span>
                      <span className="rounded bg-pearl px-1.5 text-[10px] uppercase text-muted">
                        {AUD[a.audience]}
                      </span>
                      {!a.published && <StatusChip status="upcoming" />}
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-muted">{a.body}</p>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted">
                      <span>{dateTime(a.publishAt)}</span>
                      <span>{a.createdBy.email ?? a.createdBy.phone}</span>
                      {a.canManage && (
                        <>
                          <button className="text-indigo" onClick={() => setEdit(a)}>
                            Edit
                          </button>
                          {can(me, 'announcements.delete') && (
                            <button className="text-danger" onClick={() => setDel(a)}>
                              Hatayein
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {list.data && <Pager {...list.data.meta} onPage={setPage} />}
          </Card>
        </div>
        <Card title="Naya notice">
          <form onSubmit={create} className="space-y-3">
            <Field label="Title">
              <Input
                value={f.title}
                onChange={(e) => setF({ ...f, title: e.target.value })}
                required
                minLength={3}
                maxLength={200}
              />
            </Field>
            <Field label="Message">
              <textarea
                className="min-h-28 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm"
                value={f.body}
                onChange={(e) => setF({ ...f, body: e.target.value })}
                required
                minLength={3}
                maxLength={5000}
              />
            </Field>
            <Field label="Kisko">
              <Select value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value })}>
                {isSA && <option value="institute">Poora institute</option>}
                <option value="branch">Ek branch</option>
                <option value="batch">Ek batch</option>
              </Select>
            </Field>
            {f.scope === 'branch' && (
              <Field label="Branch">
                <Select value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} required>
                  <option value="">Chunein</option>
                  {branches.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {f.scope === 'batch' && (
              <Field label="Batch">
                <Select value={f.batchId} onChange={(e) => setF({ ...f, batchId: e.target.value })} required>
                  <option value="">Chunein</option>
                  {batches.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Audience">
              <Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
                <option value="all">Sab</option>
                <option value="students">Sirf students</option>
                <option value="staff">Sirf staff / trainers</option>
              </Select>
            </Field>
            <Field
              label="Schedule (optional)"
              hint="Khali = abhi publish. Scheduled notice apne time par app feed mein dikhega."
            >
              <Input
                type="datetime-local"
                value={f.publishAt}
                onChange={(e) => setF({ ...f, publishAt: e.target.value })}
              />
            </Field>
            <Button type="submit" className="w-full" disabled={busy}>
              {f.publishAt ? 'Schedule karein' : 'Publish karein'}
            </Button>
            <p className="text-xs text-muted">
              Abhi sirf in-app notification jaati hai (turant wale notice par). Push / SMS / email baad ke phase mein.
            </p>
          </form>
        </Card>
      </div>
      <Modal open={!!edit} title="Announcement edit" onClose={() => setEdit(null)}>
        {edit && (
          <div className="space-y-3">
            <Field label="Title">
              <Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </Field>
            <Field label="Message">
              <textarea
                className="min-h-28 w-full rounded-lg border border-line bg-card px-3 py-2 text-sm"
                value={edit.body}
                onChange={(e) => setEdit({ ...edit, body: e.target.value })}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button onClick={saveEdit} disabled={busy}>
                Save
              </Button>
            </div>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Announcement hatayein?"
        message="Feed se hat jayega (record audit ke liye rehta hai)."
        danger
        busy={busy}
        onConfirm={remove}
        onClose={() => setDel(null)}
      />
    </>
  );
}
