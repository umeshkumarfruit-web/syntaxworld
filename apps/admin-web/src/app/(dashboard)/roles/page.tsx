'use client';

import { Fragment } from 'react';
import { Skeleton } from '@/components/ui/overlay';
import { Alert, Card, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import type { Permission, Role } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export default function RolesPage() {
  const roles = useLoad(() => api<{ data: Role[] }>('/roles').then((r) => r.data), []);
  const perms = useLoad(() => api<{ data: Permission[] }>('/permissions').then((r) => r.data), []);
  if (roles.error || perms.error) return <Alert>{roles.error ?? perms.error}</Alert>;
  if (!roles.data || !perms.data) return <Skeleton rows={8} />;
  const order = ['super_admin', 'branch_admin', 'trainer', 'student'];
  const rs = [...roles.data].sort((a, b) => ((order.indexOf(a.key) + 99) % 99) - ((order.indexOf(b.key) + 99) % 99));
  const modules = [...new Set(perms.data.map((p) => p.module))];

  return (
    <>
      <PageTitle title="Roles & Permissions" />
      <Alert tone="success">
        Yeh matrix database se hai (read-only). System roles sabhi institutes ke liye common hain, isliye inki
        permissions UI se nahi badalti; custom roles aage ke phase mein. Har API backend par yahi permission check karti
        hai.
      </Alert>
      <div className="mt-4">
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="py-2 pr-4">Permission</th>
                  {rs.map((r) => (
                    <th key={r.id} className="px-2 py-2 text-center whitespace-nowrap">
                      {r.name}
                      <div className="text-[10px] font-normal text-muted">{r.permissions.length}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {modules.map((m) => (
                  <Fragment key={m}>
                    <tr>
                      <td
                        colSpan={rs.length + 1}
                        className="bg-pearl px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted"
                      >
                        {m}
                      </td>
                    </tr>
                    {perms
                      .data!.filter((p) => p.module === m)
                      .map((p) => (
                        <tr key={p.key} className="border-b border-line/60">
                          <td className="py-1.5 pr-4">
                            <div className="font-mono text-xs">{p.key}</div>
                            <div className="text-xs text-muted">{p.description}</div>
                          </td>
                          {rs.map((r) => (
                            <td key={r.id} className="text-center">
                              {r.permissions.includes(p.key) ? (
                                <span className="text-success" aria-label="haan">
                                  ✓
                                </span>
                              ) : (
                                <span className="text-line" aria-label="nahi">
                                  –
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </>
  );
}
