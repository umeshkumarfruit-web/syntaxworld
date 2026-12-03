'use client';

import { BranchForm, type BranchFull } from '@/components/branch-form';
import { Skeleton, useToast } from '@/components/ui/overlay';
import { Alert, Card, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/session-context';
import { useLoad } from '@/lib/use-load';

/** Branch Admin apni branch ka naam, contact, logo aur theme khud badle */
export default function BranchSettingsPage() {
  const me = useMe();
  const toast = useToast();
  const branchId = me.branchScope === 'all' ? null : (me.branchScope[0] ?? null);
  const b = useLoad(
    () => (branchId ? api<{ data: BranchFull }>(`/branches/${branchId}`).then((r) => r.data) : Promise.resolve(null)),
    [branchId],
  );

  return (
    <>
      <PageTitle title="Branch settings" />
      <Card>
        <p className="mb-4 text-sm text-muted">
          Your branch name, contact and branding. The display name, logo and theme color are shown in this admin panel
          and to your students and trainers in the app.
        </p>
        {b.error && <Alert>{b.error}</Alert>}
        {!branchId && <Alert>No branch is linked to your account.</Alert>}
        {b.loading && !b.data ? (
          <Skeleton />
        ) : (
          b.data && (
            <div className="max-w-xl">
              <BranchForm
                key={b.data.id}
                initial={b.data}
                profileOnly
                onSaved={() => {
                  toast('Branch settings saved');
                  // Naya naam / logo / theme poore panel mein turant
                  setTimeout(() => window.location.reload(), 600);
                }}
              />
            </div>
          )
        )}
      </Card>
    </>
  );
}
