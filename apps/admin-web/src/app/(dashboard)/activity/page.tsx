'use client';

import { ActivityExplorer } from '@/components/activity-explorer';
import { Card, PageTitle } from '@/components/ui';

export default function ActivityPage() {
  return (
    <>
      <PageTitle title="Admin activity" />
      <Card>
        <ActivityExplorer />
      </Card>
    </>
  );
}
