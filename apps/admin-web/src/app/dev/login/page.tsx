'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';

const DEFAULT_SLUG = process.env.NEXT_PUBLIC_INSTITUTE_SLUG ?? 'syntax-world';

/** Developer ka alag login. Login hone ke baad check: account developer hai, warna turant logout. */
function DevLoginForm() {
  const router = useRouter();
  const next = useSearchParams().get('next');
  const [slug, setSlug] = useState(DEFAULT_SLUG);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf': '1' },
        body: JSON.stringify({ instituteSlug: slug.trim(), identifier: identifier.trim(), password }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
        setError(
          j.error?.code === 'RATE_LIMITED'
            ? 'Too many attempts. Please try again in 1 minute.'
            : (j.error?.message ?? 'Login failed'),
        );
        return;
      }
      const me = await fetch('/api/proxy/auth/me', { cache: 'no-store' });
      const j = (await me.json().catch(() => ({}))) as { data?: { permissions?: string[] } };
      if (!j.data?.permissions?.includes('developer.console')) {
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf': '1' } });
        setError('This is not a developer account. Use the admin panel login instead.');
        return;
      }
      router.replace(next?.startsWith('/dev') && !next.startsWith('//') ? next : '/dev');
    } catch {
      setError('Could not connect to the server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Institute">
        <Input value={slug} onChange={(e) => setSlug(e.target.value)} required autoComplete="organization" />
      </Field>
      <Field label="Developer email or phone">
        <Input
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          required
          autoComplete="username"
          autoFocus
        />
      </Field>
      <Field label="Password">
        <Input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoComplete="current-password"
        />
      </Field>
      {error && <Alert>{error}</Alert>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? 'Verifying...' : 'Enter console'}
      </Button>
    </form>
  );
}

export default function DevLoginPage() {
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.title = 'Developer Login';
  }, []);
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#070b16] p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(#34d399 1px, transparent 1px), linear-gradient(90deg, #34d399 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-emerald-500/20 blur-3xl"
      />
      <div className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-card p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 font-mono text-sm font-bold text-[#070b16]">
            {'</>'}
          </div>
          <div>
            <div className="font-display text-lg font-semibold">Developer Console</div>
            <div className="font-mono text-xs text-muted">restricted access</div>
          </div>
        </div>
        <Suspense>
          <DevLoginForm />
        </Suspense>
      </div>
    </main>
  );
}
