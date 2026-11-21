'use client';

import { useState } from 'react';
import { Skeleton, Tabs, useToast } from '@/components/ui/overlay';
import { Alert, Button, Card, PageTitle, Pager } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useLoad } from '@/lib/use-load';

type Note = {
  id: string;
  category: string;
  type: string | null;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
};
type Pref = {
  channel: string;
  category: string;
  enabled: boolean;
  delivered: boolean;
};

const bump = () => window.dispatchEvent(new Event('sw-notifications'));

export default function NotificationsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<'inbox' | 'prefs'>('inbox');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const list = useLoad(
    () =>
      api<Paged<Note> & { unreadCount: number }>(
        `/me/notifications${qs({ unread: unreadOnly ? 'true' : '', page, pageSize: 20 })}`,
      ),
    [unreadOnly, page],
  );
  const prefs = useLoad(() => api<{ data: Pref[] }>('/me/notification-preferences').then((r) => r.data), []);

  async function read(id: string) {
    await api(`/me/notifications/${id}/read`, { method: 'POST' }).catch(() => undefined);
    list.reload();
    bump();
  }
  async function readAll() {
    await api('/me/notifications/read-all', { method: 'POST' });
    toast('Sab read mark ho gaye');
    list.reload();
    bump();
  }
  async function toggle(p: Pref) {
    try {
      await api('/me/notification-preferences', {
        method: 'PUT',
        body: {
          items: [{ channel: p.channel, category: p.category, enabled: !p.enabled }],
        },
      });
      prefs.reload();
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }
  const channels = [...new Set(prefs.data?.map((p) => p.channel) ?? [])];
  const cats = [...new Set(prefs.data?.map((p) => p.category) ?? [])];

  return (
    <>
      <PageTitle title="Notifications" />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: 'inbox',
            label: `Inbox${list.data?.unreadCount ? ` (${list.data.unreadCount})` : ''}`,
          },
          { key: 'prefs', label: 'Settings' },
        ]}
      />
      {tab === 'inbox' && (
        <Card
          action={
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => (setPage(1), setUnreadOnly((x) => !x))}>
                {unreadOnly ? 'Sab dikhayein' : 'Sirf unread'}
              </Button>
              <Button variant="ghost" onClick={readAll} disabled={!list.data?.unreadCount}>
                Sab read
              </Button>
            </div>
          }
        >
          {list.error && <Alert>{list.error}</Alert>}
          {list.loading && !list.data ? (
            <Skeleton />
          ) : list.data?.data.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Koi notification nahi</p>
          ) : (
            <ul className="divide-y divide-line">
              {list.data?.data.map((n) => (
                <li key={n.id} className={`flex gap-3 py-3 ${n.readAt ? 'opacity-70' : ''}`}>
                  <span
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.readAt ? 'bg-transparent' : 'bg-indigo'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span className="font-medium">{n.title}</span>
                      <span className="rounded bg-pearl px-1.5 text-[10px] uppercase text-muted">{n.category}</span>
                    </div>
                    <p className="text-sm text-muted">{n.body}</p>
                    <div className="text-xs text-muted">{dateTime(n.createdAt)}</div>
                  </div>
                  {!n.readAt && (
                    <button className="self-start text-xs text-indigo" onClick={() => read(n.id)}>
                      Read
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {list.data && <Pager {...list.data.meta} onPage={setPage} />}
        </Card>
      )}
      {tab === 'prefs' && (
        <Card title="Kaun si notifications chahiye">
          {!prefs.data ? (
            <Skeleton />
          ) : (
            <div className="overflow-x-auto">
              <table className="text-sm">
                <thead>
                  <tr>
                    <th className="py-2 pr-6 text-left">Category</th>
                    {channels.map((c) => (
                      <th key={c} className="px-4 py-2 capitalize">
                        {c.replace('_', '-')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cats.map((cat) => (
                    <tr key={cat} className="border-t border-line">
                      <td className="py-2 pr-6 capitalize">{cat}</td>
                      {channels.map((ch) => {
                        const p = prefs.data!.find((x) => x.channel === ch && x.category === cat)!;
                        return (
                          <td key={ch} className="px-4 text-center">
                            <input
                              type="checkbox"
                              checked={p.enabled}
                              onChange={() => toggle(p)}
                              aria-label={`${cat} ${ch}`}
                            />
                            {!p.delivered && <div className="text-[10px] text-muted">jald</div>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-muted">
                Abhi sirf in-app notifications deliver hoti hain. Email/SMS/push ki setting save hoti hai, delivery
                Phase 10 mein.
              </p>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
