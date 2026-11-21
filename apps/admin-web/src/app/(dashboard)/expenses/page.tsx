'use client';

import { type FormEvent, useState } from 'react';
import { ConfirmDialog, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, Money, PageTitle, Pager, Select, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { date } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type Expense = {
  id: string;
  category: string;
  amount: string;
  spentOn: string;
  description: string | null;
  branch: { id: string; code: string };
  recordedBy: { email: string | null; phone: string | null };
};
type ExpenseList = Paged<Expense> & {
  totals: { amount: string; byCategory: { category: string; amount: string; count: number }[] };
};

const CATS = ['rent', 'electricity', 'internet', 'marketing', 'maintenance', 'stationery', 'other'];
const ymd = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function ExpensesPage() {
  const me = useMe();
  const toast = useToast();
  const [filter, setFilter] = useState({ from: `${ymd().slice(0, 8)}01`, to: ymd(), category: '', branchId: '' });
  const [applied, setApplied] = useState(filter);
  const [page, setPage] = useState(1);
  const [f, setF] = useState({ branchId: '', category: 'electricity', amount: '', spentOn: ymd(), description: '' });
  const [busy, setBusy] = useState(false);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [reason, setReason] = useState('');
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(() => api<ExpenseList>(`/expenses${qs({ ...applied, page, pageSize: 20 })}`), [applied, page]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/expenses', {
        method: 'POST',
        body: {
          branchId: f.branchId || branches.data?.[0]?.id,
          category: f.category,
          amount: Number(f.amount),
          spentOn: f.spentOn,
          ...(f.description.trim() ? { description: f.description.trim() } : {}),
        },
      });
      toast('Expense record ho gaya');
      setF({ ...f, amount: '', description: '' });
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }
  async function doVoid() {
    if (!voiding) return;
    setBusy(true);
    try {
      await api(`/expenses/${voiding.id}/void`, { method: 'POST', body: { reason: reason.trim() } });
      toast('Void ho gaya (record audit mein)');
      setVoiding(null);
      setReason('');
      list.reload();
    } catch (err) {
      toast((err as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle
        title="Branch expenses"
        action={
          <Button
            variant="ghost"
            disabled={!list.data}
            onClick={() =>
              list.data &&
              downloadCsv(
                `expenses-${applied.from}-${applied.to}`,
                ['Date', 'Branch', 'Category', 'Amount', 'Description', 'Recorded by'],
                list.data.data.map((x) => [
                  x.spentOn,
                  x.branch.code,
                  x.category,
                  x.amount,
                  x.description,
                  x.recordedBy.email ?? x.recordedBy.phone,
                ]),
              )
            }
          >
            CSV (is page ka)
          </Button>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <form
              className="mb-4 flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setApplied(filter);
              }}
            >
              <Field label="From">
                <Input
                  type="date"
                  value={filter.from}
                  onChange={(e) => setFilter({ ...filter, from: e.target.value })}
                />
              </Field>
              <Field label="To">
                <Input type="date" value={filter.to} onChange={(e) => setFilter({ ...filter, to: e.target.value })} />
              </Field>
              <Field label="Category">
                <Select value={filter.category} onChange={(e) => setFilter({ ...filter, category: e.target.value })}>
                  <option value="">Sab</option>
                  {CATS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              {(branches.data?.length ?? 0) > 1 && (
                <Field label="Branch">
                  <Select value={filter.branchId} onChange={(e) => setFilter({ ...filter, branchId: e.target.value })}>
                    <option value="">Sab</option>
                    {branches.data?.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Button type="submit">Dikhayein</Button>
            </form>
            {list.error && <Alert>{list.error}</Alert>}
            {!list.data ? (
              <Skeleton />
            ) : (
              <>
                <div className="mb-4 flex flex-wrap gap-3 text-sm">
                  <span>
                    Kul: <Money v={list.data.totals.amount} className="font-semibold text-money" />
                  </span>
                  {list.data.totals.byCategory.map((c) => (
                    <span key={c.category} className="rounded bg-pearl px-2 py-0.5 text-xs">
                      {c.category}: <Money v={c.amount} />
                    </span>
                  ))}
                </div>
                <Table
                  head={['Date', 'Branch', 'Category', 'Amount', 'Description', 'By', '']}
                  empty={list.data.data.length === 0}
                >
                  {list.data.data.map((x) => (
                    <tr key={x.id}>
                      <Td>{date(x.spentOn)}</Td>
                      <Td>{x.branch.code}</Td>
                      <Td className="capitalize">{x.category}</Td>
                      <Td>
                        <Money v={x.amount} />
                      </Td>
                      <Td className="max-w-56 text-xs">{x.description ?? '-'}</Td>
                      <Td className="text-xs text-muted">{x.recordedBy.email ?? x.recordedBy.phone}</Td>
                      <Td>
                        {can(me, 'expenses.delete') && (
                          <button className="text-xs text-danger" onClick={() => setVoiding(x)}>
                            Void
                          </button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Table>
                <Pager {...list.data.meta} onPage={setPage} />
              </>
            )}
          </Card>
        </div>
        {can(me, 'expenses.create') && (
          <Card title="Naya expense">
            <form onSubmit={add} className="space-y-3">
              {(branches.data?.length ?? 0) > 1 && (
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
              <Field label="Category">
                <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                  {CATS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Amount (₹)">
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={f.amount}
                  onChange={(e) => setF({ ...f, amount: e.target.value })}
                  required
                />
              </Field>
              <Field label="Date">
                <Input
                  type="date"
                  max={ymd()}
                  value={f.spentOn}
                  onChange={(e) => setF({ ...f, spentOn: e.target.value })}
                  required
                />
              </Field>
              <Field label="Description">
                <Input
                  value={f.description}
                  onChange={(e) => setF({ ...f, description: e.target.value })}
                  maxLength={300}
                />
              </Field>
              <Button type="submit" className="w-full" disabled={busy}>
                Save
              </Button>
              <p className="text-xs text-muted">
                Galat entry delete nahi hoti; Super Admin reason ke saath void karta hai. Salary yahan nahi (Phase 9).
              </p>
            </form>
          </Card>
        )}
      </div>
      <ConfirmDialog
        open={!!voiding}
        title="Expense void karein?"
        message="Total se hat jayega; record audit log mein reason ke saath rahega."
        danger
        busy={busy || reason.trim().length < 3}
        onConfirm={doVoid}
        onClose={() => setVoiding(null)}
      >
        <Field label="Reason">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </>
  );
}
