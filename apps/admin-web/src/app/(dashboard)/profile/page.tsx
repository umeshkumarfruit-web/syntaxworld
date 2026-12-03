'use client';

import { type FormEvent, useState } from 'react';
import { useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, Input, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session-context';

export default function ProfilePage() {
  const me = useMe();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next !== again) return setError('The two new passwords do not match');
    setBusy(true);
    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: cur, newPassword: next },
      });
      setCur('');
      setNext('');
      setAgain('');
      toast('Password changed. Other devices have been logged out.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Profile" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Account">
          <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
            <dt className="text-muted">Email</dt>
            <dd>{me.user.email ?? '-'}</dd>
            <dt className="text-muted">Phone</dt>
            <dd>{me.user.phone ?? '-'}</dd>
            <dt className="text-muted">Institute</dt>
            <dd>{me.branding?.name ?? me.institute.name}</dd>
            <dt className="text-muted">Roles</dt>
            <dd>{me.roles.map((r) => (r.branch ? `${r.name} (${r.branch.code})` : r.name)).join(', ')}</dd>
          </dl>
        </Card>
        <Card title="Change password">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Current password">
              <Input
                type="password"
                autoComplete="current-password"
                value={cur}
                onChange={(e) => setCur(e.target.value)}
                required
              />
            </Field>
            <Field label="New password" hint="At least 10 characters; the backend checks the policy.">
              <Input
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                required
                minLength={10}
              />
            </Field>
            <Field label="Confirm new password">
              <Input
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                required
              />
            </Field>
            {error && <Alert>{error}</Alert>}
            <Button type="submit" disabled={busy}>
              {busy ? 'Changing...' : 'Change password'}
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
