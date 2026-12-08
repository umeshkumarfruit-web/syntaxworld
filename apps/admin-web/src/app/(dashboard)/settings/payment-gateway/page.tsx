'use client';

import { type FormEvent, useState } from 'react';
import { ConfirmDialog, Empty, Modal, Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle, Select, StatusChip } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { can, useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type GatewayAccount = {
  id: string;
  provider: 'razorpay';
  integrationType: string;
  env: 'test' | 'live';
  displayName: string | null;
  merchantRef: string | null;
  keyId: string;
  keySecretSet: boolean;
  webhookSecretSet: boolean;
  webhookPath: string;
  webhookUrl: string | null;
  status: 'draft' | 'verified' | 'active' | 'disabled' | 'error';
  lastVerifiedAt: string | null;
  lastVerifyError: string | null;
  activatedAt: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  secretsUpdatedAt: string;
  paymentsReady: boolean;
  branch: Branch;
};

const STATUS_HELP: Record<GatewayAccount['status'], string> = {
  draft: 'Saved. Test the connection next.',
  verified:
    'Connection works. Click "Activate online payments" (test keys: webhook optional; live keys need the webhook secret).',
  active: 'Students of this branch can pay online. Money settles to this Razorpay account.',
  error: 'Razorpay rejected the keys. Enter the correct Key Secret.',
  disabled: 'Online payments are off for this account.',
};

const emptyForm = {
  branchId: '',
  env: 'test' as 'test' | 'live',
  keyId: '',
  keySecret: '',
  webhookSecret: '',
  displayName: '',
  merchantRef: '',
};

export default function PaymentGatewayPage() {
  const me = useMe();
  const toast = useToast();
  const canManage = can(me, 'finance.gateway.manage');
  const canLive = can(me, 'finance.gateway.live');
  const [branchFilter, setBranchFilter] = useState('');
  const [showDisabled, setShowDisabled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<GatewayAccount | null>(null);
  const [edit, setEdit] = useState({
    keyId: '',
    keySecret: '',
    webhookSecret: '',
    displayName: '',
    merchantRef: '',
    reason: '',
  });
  const [disabling, setDisabling] = useState<GatewayAccount | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');

  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const list = useLoad(
    () =>
      api<{ data: GatewayAccount[] }>(`/finance/gateway-accounts${qs({ branchId: branchFilter })}`).then((r) => r.data),
    [branchFilter],
  );
  const rows = (list.data ?? []).filter((a) => showDisabled || a.status !== 'disabled');

  async function run(label: string, fn: () => Promise<unknown>, ok: string) {
    setBusy(label);
    try {
      await fn();
      toast(ok);
      list.reload();
      return true;
    } catch (err) {
      toast((err as Error).message, 'danger');
      list.reload();
      return false;
    } finally {
      setBusy('');
    }
  }

  async function submitCreate(e: FormEvent) {
    e.preventDefault();
    const body = {
      branchId: form.branchId || branches.data?.[0]?.id,
      env: form.env,
      keyId: form.keyId.trim(),
      keySecret: form.keySecret.trim(),
      ...(form.webhookSecret.trim() ? { webhookSecret: form.webhookSecret.trim() } : {}),
      ...(form.displayName.trim() ? { displayName: form.displayName.trim() } : {}),
      ...(form.merchantRef.trim() ? { merchantRef: form.merchantRef.trim() } : {}),
    };
    const ok = await run(
      'create',
      () => api('/finance/gateway-accounts', { method: 'POST', body }),
      'Account saved. Now test the connection.',
    );
    if (ok) {
      setCreating(false);
      setForm(emptyForm);
    }
  }

  async function submitEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const body: Record<string, string> = { reason: edit.reason.trim() };
    if (edit.keySecret.trim()) {
      body.keySecret = edit.keySecret.trim();
      if (edit.keyId.trim() && edit.keyId.trim() !== editing.keyId) body.keyId = edit.keyId.trim();
    }
    if (edit.webhookSecret.trim()) body.webhookSecret = edit.webhookSecret.trim();
    if (edit.displayName.trim() !== (editing.displayName ?? '')) body.displayName = edit.displayName.trim();
    if (edit.merchantRef.trim() !== (editing.merchantRef ?? '')) body.merchantRef = edit.merchantRef.trim();
    const ok = await run(
      'edit',
      () => api(`/finance/gateway-accounts/${editing.id}`, { method: 'PATCH', body }),
      'Changes saved',
    );
    if (ok) setEditing(null);
  }

  function openEdit(a: GatewayAccount) {
    setEditing(a);
    setEdit({
      keyId: a.keyId,
      keySecret: '',
      webhookSecret: '',
      displayName: a.displayName ?? '',
      merchantRef: a.merchantRef ?? '',
      reason: '',
    });
  }

  const copy = (text: string) =>
    navigator.clipboard.writeText(text).then(
      () => toast('Copied'),
      () => toast('Copy failed', 'danger'),
    );

  return (
    <>
      <PageTitle
        title="Payment gateway"
        action={
          canManage && (
            <Button
              onClick={() => {
                setForm({ ...emptyForm, branchId: branchFilter || branches.data?.[0]?.id || '' });
                setCreating(true);
              }}
            >
              Connect Razorpay account
            </Button>
          )
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <Card>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Branch">
                <Select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)}>
                  <option value="">All my branches</option>
                  {(branches.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" checked={showDisabled} onChange={(e) => setShowDisabled(e.target.checked)} />
                Show disabled accounts
              </label>
            </div>
          </Card>

          {list.error && <Alert>{list.error}</Alert>}
          {rows.some((a) => a.status === 'active') && (
            <Alert tone="success">
              Online payments are active for{' '}
              {rows
                .filter((a) => a.status === 'active')
                .map((a) => a.branch.name)
                .join(', ')}
              . Keys are saved on the server for the branch, so they work on every computer and browser. You do not
              need to enter them again.
            </Alert>
          )}
          {list.loading && !list.data ? (
            <Skeleton rows={3} />
          ) : rows.length === 0 ? (
            <Card>
              <Empty
                text="No payment account connected"
                hint="Students can pay online only after the branch connects and activates its own Razorpay account."
              />
            </Card>
          ) : (
            rows.map((a) => (
              <Card
                key={a.id}
                title={`${a.branch.code} · ${a.branch.name}`}
                action={
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${a.env === 'live' ? 'bg-danger/10 text-danger' : 'bg-indigo/10 text-indigo'}`}
                    >
                      {a.env === 'live' ? 'Live mode' : 'Test mode'}
                    </span>
                    <StatusChip status={a.status} />
                  </div>
                }
              >
                <p className="mb-4 text-sm text-muted">{STATUS_HELP[a.status]}</p>
                {a.lastVerifyError && a.status !== 'disabled' && <Alert>{a.lastVerifyError}</Alert>}
                <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                  <Item label="Provider" value={`Razorpay${a.displayName ? ` · ${a.displayName}` : ''}`} />
                  <Item label="Key ID" value={a.keyId} mono />
                  <Item label="Key Secret" value={a.keySecretSet ? 'Saved (hidden)' : 'Not set'} />
                  <Item label="Webhook secret" value={a.webhookSecretSet ? 'Saved (hidden)' : 'Not set'} />
                  <Item label="Merchant ID" value={a.merchantRef ?? '-'} />
                  <Item label="Last successful test" value={a.lastVerifiedAt ? dateTime(a.lastVerifiedAt) : 'Never'} />
                  <Item label="Active since" value={a.activatedAt ? dateTime(a.activatedAt) : '-'} />
                  <Item label="Credentials updated" value={dateTime(a.secretsUpdatedAt)} />
                  {a.disabledAt && (
                    <Item label="Disabled" value={`${dateTime(a.disabledAt)} · ${a.disabledReason ?? ''}`} />
                  )}
                </dl>
                <div className="mt-4 rounded-lg bg-pearl p-3 text-sm">
                  <div className="text-xs font-medium text-muted">
                    Webhook URL (paste in Razorpay Dashboard → Webhooks)
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="break-all">{a.webhookUrl ?? `<your public API address>${a.webhookPath}`}</code>
                    <Button
                      variant="ghost"
                      className="px-2 py-1 text-xs"
                      onClick={() => copy(a.webhookUrl ?? a.webhookPath)}
                    >
                      Copy
                    </Button>
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    Events: payment.captured, payment.failed, order.paid, refund.processed
                  </div>
                </div>
                {canManage && a.status !== 'disabled' && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button
                      variant="ghost"
                      disabled={!!busy}
                      onClick={() =>
                        run(
                          'verify',
                          () => api(`/finance/gateway-accounts/${a.id}/verify`, { method: 'POST' }),
                          'Connection successful',
                        )
                      }
                    >
                      {busy === 'verify' ? 'Testing...' : 'Test connection'}
                    </Button>
                    {a.status === 'verified' && (
                      <Button
                        disabled={!!busy || (a.env === 'live' && !canLive)}
                        onClick={() =>
                          run(
                            'activate',
                            () => api(`/finance/gateway-accounts/${a.id}/activate`, { method: 'POST' }),
                            'Online payments activated',
                          )
                        }
                      >
                        Activate online payments
                      </Button>
                    )}
                    <Button variant="ghost" disabled={!!busy} onClick={() => openEdit(a)}>
                      Update keys or details
                    </Button>
                    <Button variant="danger" disabled={!!busy} onClick={() => setDisabling(a)}>
                      Disable
                    </Button>
                  </div>
                )}
              </Card>
            ))
          )}
        </div>

        <Card title="How to set up">
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>
              The branch creates its own Razorpay account and completes KYC with the branch bank account. Online fees of
              this branch settle there.
            </li>
            <li>
              In Razorpay Dashboard (Test Mode) open Account &amp; Settings → API Keys and generate a Key ID and Key
              Secret.
            </li>
            <li>
              Click <b>Connect Razorpay account</b> and enter them. The secret is encrypted and never shown again.
            </li>
            <li>
              Click <b>Test connection</b>.
            </li>
            <li>
              In Razorpay Dashboard → Webhooks add the webhook URL shown on the card, choose a webhook secret, and save
              the same secret here.
            </li>
            <li>
              Click <b>Activate online payments</b>.
            </li>
          </ol>
          <p className="mt-3 text-xs text-muted">
            Live mode uses real money. Only a Super Admin can manage live accounts, and only when live payments are
            enabled on the server.
          </p>
        </Card>
      </div>

      <Modal open={creating} title="Connect Razorpay account" onClose={() => setCreating(false)} wide>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitCreate} autoComplete="off">
          <Field label="Branch">
            <Select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} required>
              {(branches.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Mode">
            <Select value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value as 'test' | 'live' })}>
              <option value="test">Test mode (no real money)</option>
              {canLive && <option value="live">Live mode (real money)</option>}
            </Select>
          </Field>
          <Field label="Key ID" hint={form.env === 'test' ? 'Starts with rzp_test_' : 'Starts with rzp_live_'}>
            <Input value={form.keyId} onChange={(e) => setForm({ ...form, keyId: e.target.value })} required />
          </Field>
          <Field label="Key Secret" hint="Stored encrypted. It will not be shown again.">
            <Input
              type="password"
              autoComplete="new-password"
              value={form.keySecret}
              onChange={(e) => setForm({ ...form, keySecret: e.target.value })}
              required
            />
          </Field>
          <Field label="Webhook secret (optional now)" hint="Required before activation">
            <Input
              type="password"
              autoComplete="new-password"
              value={form.webhookSecret}
              onChange={(e) => setForm({ ...form, webhookSecret: e.target.value })}
            />
          </Field>
          <Field label="Display name (optional)">
            <Input
              value={form.displayName}
              maxLength={80}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
            />
          </Field>
          <Field label="Razorpay Merchant ID (optional)">
            <Input
              value={form.merchantRef}
              maxLength={100}
              onChange={(e) => setForm({ ...form, merchantRef: e.target.value })}
            />
          </Field>
          <div className="flex items-end justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy === 'create'}>
              {busy === 'create' ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={!!editing} title="Update keys or details" onClose={() => setEditing(null)} wide>
        {editing && (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={submitEdit} autoComplete="off">
            <Field label="Key ID" hint="Change only together with a new Key Secret">
              <Input value={edit.keyId} onChange={(e) => setEdit({ ...edit, keyId: e.target.value })} />
            </Field>
            <Field
              label="New Key Secret"
              hint="Leave empty to keep the current one. Checked with Razorpay before saving."
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={edit.keySecret}
                onChange={(e) => setEdit({ ...edit, keySecret: e.target.value })}
              />
            </Field>
            <Field label="New webhook secret" hint="The previous secret keeps working for 24 hours">
              <Input
                type="password"
                autoComplete="new-password"
                value={edit.webhookSecret}
                onChange={(e) => setEdit({ ...edit, webhookSecret: e.target.value })}
              />
            </Field>
            <Field label="Display name">
              <Input
                value={edit.displayName}
                maxLength={80}
                onChange={(e) => setEdit({ ...edit, displayName: e.target.value })}
              />
            </Field>
            <Field label="Razorpay Merchant ID">
              <Input
                value={edit.merchantRef}
                maxLength={100}
                onChange={(e) => setEdit({ ...edit, merchantRef: e.target.value })}
              />
            </Field>
            <Field label="Reason for change">
              <Input
                value={edit.reason}
                minLength={3}
                maxLength={300}
                onChange={(e) => setEdit({ ...edit, reason: e.target.value })}
                required
              />
            </Field>
            <div className="flex items-end justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy === 'edit'}>
                {busy === 'edit' ? 'Saving...' : 'Save changes'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={!!disabling}
        title="Disable payment account"
        danger
        busy={busy === 'disable'}
        confirmLabel="Disable"
        message={
          <>
            Students of <b>{disabling?.branch.name}</b> will not be able to pay online with this account. This cannot be
            undone; you can connect a new account later.
          </>
        }
        onClose={() => {
          setDisabling(null);
          setReason('');
        }}
        onConfirm={async () => {
          if (!disabling) return;
          const ok = await run(
            'disable',
            () =>
              api(`/finance/gateway-accounts/${disabling.id}/disable`, {
                method: 'POST',
                body: { reason: reason.trim() },
              }),
            'Account disabled',
          );
          if (ok) {
            setDisabling(null);
            setReason('');
          }
        }}
      >
        <Field label="Reason (min 3 letters)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </>
  );
}

function Item({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-medium text-muted">{label}</dt>
      <dd className={mono ? 'font-mono text-xs break-all' : ''}>{value}</dd>
    </div>
  );
}
