'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ToastProvider } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { can, type Me, MeContext } from '@/lib/session-context';

/** Developer ka alag panel: apna login (/dev/login), apna header, admin panel ka menu nahi. Hamesha dark. */
export default function DevLayout({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const router = useRouter();

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.title = 'Developer Console';
    api<{ data: Me }>('/auth/me')
      .then((r) => setMe(r.data))
      .catch(() => router.replace('/dev/login'));
  }, [router]);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'x-csrf': '1' } });
    router.replace('/dev/login');
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070b16] font-mono text-sm text-emerald-400">
        <span className="animate-pulse">connecting…</span>
      </div>
    );
  }
  if (!can(me, 'developer.console')) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#070b16] p-6 text-center text-sm text-white/80">
        <p>This panel is only for the developer account.</p>
        <div className="flex gap-4">
          <Link href="/dashboard" className="text-emerald-400 underline">
            Go to admin panel
          </Link>
          <button className="text-red-400 underline" onClick={logout}>
            Logout
          </button>
        </div>
      </div>
    );
  }

  const who = me.user.fullName ?? me.user.email ?? me.user.phone ?? 'developer';
  return (
    <MeContext.Provider value={me}>
      <ToastProvider>
        <div className="min-h-screen bg-pearl">
          <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070b16]/95 text-white backdrop-blur">
            <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-3 md:px-8">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 font-mono text-sm font-bold text-[#070b16]">
                {'</>'}
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold leading-tight">Developer Console</div>
                <div className="truncate text-xs text-white/50">{me.institute.name}</div>
              </div>
              <span className="ml-1 hidden rounded-md border border-emerald-400/40 bg-emerald-400/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300 sm:inline">
                DEV
              </span>
              <div className="ml-auto flex items-center gap-3 text-sm">
                {can(me, 'dashboard.read') && (
                  <Link href="/dashboard" className="hidden text-white/70 hover:text-white md:inline">
                    Admin panel →
                  </Link>
                )}
                <span className="hidden max-w-48 truncate font-mono text-xs text-white/60 md:inline">{who}</span>
                <button
                  onClick={logout}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-white/10"
                >
                  Logout
                </button>
              </div>
            </div>
          </header>
          <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">{children}</main>
        </div>
      </ToastProvider>
    </MeContext.Provider>
  );
}
