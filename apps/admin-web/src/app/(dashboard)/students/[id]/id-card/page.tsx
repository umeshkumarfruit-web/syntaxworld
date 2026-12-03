'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { IdCardView } from '@/components/id-card';
import { Button, Card, PageTitle } from '@/components/ui';

export default function StudentIdCardPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <PageTitle
        title="Student ID card"
        action={
          <Link href={`/students/${id}`}>
            <Button variant="ghost">Back to profile</Button>
          </Link>
        }
      />
      <Card>
        <IdCardView studentId={id} />
      </Card>
    </>
  );
}
