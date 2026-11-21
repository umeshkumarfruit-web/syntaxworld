'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BranchForm, type BranchFull } from '@/components/branch-form';
import { ConfirmDialog, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Input, PageTitle, Pager, Select, StatusChip, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

export default function BranchesPage() {
  const me = useMe();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [active, setActive] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<BranchFull | null>(null);
  const [toggle, setToggle] = useState<BranchFull | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useLoad(
    () => api<Paged<BranchFull>>(`/branches${qs({ q: search, isActive: active, page, pageSize: 20 })}`),
    [search, active, page],
  );
  const canEdit = can(me, 'branches.update');

  async function doToggle() {
    if (!toggle) return;
    setBusy(true);
    try {
      await api(`/branches/${toggle.id}`, {
        method: 'PATCH',
        body: { isActive: !toggle.isActive },
      });
      toast(`${toggle.code} ${toggle.isActive ? 'deactivate' : 'activate'} ho gayi`);
      setToggle(null);
      list.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle
        title="Branches"
        action={can(me, 'branches.create') && <Button onClick={() => setCreating(true)}>+ Nayi branch</Button>}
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
          <Input className="max-w-xs" placeholder="Naam ya code" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select className="max-w-40" value={active} onChange={(e) => (setPage(1), setActive(e.target.value))}>
            <option value="">Sab</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </Select>
          <Button variant="ghost" type="submit">
            Search
          </Button>
        </form>
        {list.error && <Alert>{list.error}</Alert>}
        {list.loading && !list.data ? (
          <Skeleton />
        ) : (
          <Table head={['Code', 'Naam', 'Contact', 'Status', 'Bani', '']} empty={list.data?.data.length === 0}>
            {list.data?.data.map((b) => (
              <tr key={b.id}>
                <Td className="font-mono text-xs">{b.code}</Td>
                <Td>
                  <Link href={`/branches/${b.id}`} className="font-medium text-indigo">
                    {b.name}
                  </Link>
                  {b.address && <div className="max-w-xs truncate text-xs text-muted">{b.address}</div>}
                </Td>
                <Td className="text-muted">{b.phone ?? '-'}</Td>
                <Td>
                  <StatusChip status={b.isActive ? 'active' : 'inactive'} />
                </Td>
                <Td>{date(b.createdAt)}</Td>
                <Td className="whitespace-nowrap text-right">
                  {canEdit && (
                    <>
                      <button className="mr-3 text-indigo" onClick={() => setEditing(b)}>
                        Edit
                      </button>
                      <button className={b.isActive ? 'text-danger' : 'text-success'} onClick={() => setToggle(b)}>
                        {b.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
        {list.data && <Pager {...list.data.meta} onPage={setPage} />}
      </Card>

      <Modal open={creating} title="Nayi branch" onClose={() => setCreating(false)}>
        <BranchForm
          onCancel={() => setCreating(false)}
          onSaved={(b) => {
            setCreating(false);
            toast(`Branch ${b.code} ban gayi`);
            list.reload();
          }}
        />
      </Modal>
      <Modal open={!!editing} title={`Edit ${editing?.code ?? ''}`} onClose={() => setEditing(null)}>
        {editing && (
          <BranchForm
            initial={editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              toast('Branch update ho gayi');
              list.reload();
            }}
          />
        )}
      </Modal>
      <ConfirmDialog
        open={!!toggle}
        title={toggle?.isActive ? 'Branch deactivate karein?' : 'Branch activate karein?'}
        message={
          toggle?.isActive
            ? `${toggle.name} inactive ho jayegi. Data delete nahi hota; baad mein phir activate kar sakte hain.`
            : `${toggle?.name} phir se active ho jayegi.`
        }
        danger={toggle?.isActive}
        busy={busy}
        onConfirm={doToggle}
        onClose={() => setToggle(null)}
      />
    </>
  );
}
