'use client';

import { AttendanceZones } from '@/components/attendance-zones';
import { Alert, Card, PageTitle } from '@/components/ui';
import { Skeleton } from '@/components/ui/overlay';
import { api, type Paged } from '@/lib/api';
import { can, useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type DevBranch = Branch & { deletedAt: string | null };

export default function AttendanceZonesPage() {
  const me = useMe();
  const dev = can(me, 'developer.console');
  // Developer ke paas branches.read nahi hai: uski list developer API se
  const branches = useLoad(
    () =>
      dev
        ? api<{ data: DevBranch[] }>('/developer/branches').then((r) => r.data.filter((b) => !b.deletedAt))
        : api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data),
    [dev],
  );
  if (!can(me, 'attendance.zones.manage')) return <Alert>You do not have access to attendance zones.</Alert>;
  return (
    <>
      <PageTitle title="Attendance zones" />
      <Card>
        {branches.error && <Alert>{branches.error}</Alert>}
        {!branches.data ? <Skeleton /> : <AttendanceZones branches={branches.data} />}
      </Card>
    </>
  );
}
