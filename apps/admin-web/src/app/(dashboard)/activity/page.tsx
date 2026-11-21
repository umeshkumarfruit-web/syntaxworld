'use client';

import { useState } from 'react';
import { ActivityList } from '@/components/activity-list';
import { Button, Card, Field, Input, PageTitle, Select } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

const ACTIONS = [
  ['', 'All actions'],
  ['auth.', 'Login / password'],
  ['branch.', 'Branch'],
  ['staff.', 'Staff'],
  ['student.', 'Student'],
  ['enrollment.', 'Enrollment'],
  ['batch.', 'Batch'],
  ['course.', 'Course'],
  ['fee', 'Fees / plans'],
  ['discount.', 'Discount'],
  ['payment.', 'Payment'],
  ['refund.', 'Refund'],
  ['cash.', 'Cash closing'],
];

export default function ActivityPage() {
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const [form, setForm] = useState({
    branchId: '',
    action: '',
    entityType: '',
    from: '',
    to: '',
  });
  const [filters, setFilters] = useState(form);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <PageTitle title="Admin activity" />
      <Card>
        <form
          className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters(form);
          }}
        >
          <Field label="Branch">
            <Select value={form.branchId} onChange={set('branchId')}>
              <option value="">All</option>
              {branches.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Action">
            <Select value={form.action} onChange={set('action')}>
              {ACTIONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Record type">
            <Input value={form.entityType} onChange={set('entityType')} placeholder="jaise payment" />
          </Field>
          <Field label="From">
            <Input type="date" value={form.from} onChange={set('from')} />
          </Field>
          <Field label="To">
            <Input type="date" value={form.to} onChange={set('to')} />
          </Field>
          <div className="flex items-end">
            <Button type="submit" className="w-full">
              Filter
            </Button>
          </div>
        </form>
        <ActivityList filters={filters} pageSize={25} />
        <p className="mt-3 text-xs text-muted">
          The audit log is read-only (entries cannot be edited or deleted). The backend hides values such as passwords,
          tokens and OTPs.
        </p>
      </Card>
    </>
  );
}
