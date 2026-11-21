'use client';

import { createContext, useContext } from 'react';

export type Me = {
  user: { id: string; email: string | null; phone: string | null };
  institute: { id: string; name: string; slug: string };
  roles: {
    key: string;
    name: string;
    branch: { id: string; code: string; name: string } | null;
  }[];
  branchScope: 'all' | string[];
  permissions: string[];
};

export const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error('useMe outside dashboard');
  return me;
}

export const can = (me: Me, perm: string) => me.permissions.includes(perm);
