'use client';

import { useState } from 'react';
import { Modal, useToast } from '@/components/ui/overlay';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { api, type Paged } from '@/lib/api';
import { useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

export type CourseForm = {
  id?: string;
  code: string;
  title: string;
  description: string;
  baseFee: string;
  durationDays: string;
  status: string;
  /** '' = sab branches (shared). Branch Admin ka course hamesha uski branch ka */
  branchId: string;
};

/** Course create/edit. Fee string mein jaati hai, hisaab backend karta hai. */
export function CourseModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: CourseForm;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const me = useMe();
  const isSA = me.branchScope === 'all';
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const branches = useLoad(
    () => (isSA ? api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data) : Promise.resolve([] as Branch[])),
    [isSA],
  );
  const set = (k: keyof CourseForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    setError('');
    const body = {
      title: f.title.trim(),
      ...(f.description.trim() ? { description: f.description.trim() } : {}),
      baseFee: Number(f.baseFee),
      ...(f.durationDays ? { durationDays: Number(f.durationDays) } : {}),
      status: f.status,
      // Sirf Super Admin branch chunta/badalta hai
      ...(isSA && (!f.id || f.branchId !== initial.branchId) ? { branchId: f.branchId || null } : {}),
    };
    try {
      if (f.id) await api(`/courses/${f.id}`, { method: 'PATCH', body });
      else await api('/courses', { method: 'POST', body: { ...body, code: f.code.trim().toUpperCase() } });
      toast(f.id ? 'Course updated' : 'Course created');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title={f.id ? `Course edit: ${f.code}` : 'New course'} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Code (A-Z, 0-9, -)">
            <Input value={f.code} onChange={set('code')} disabled={!!f.id} maxLength={20} />
          </Field>
          <Field label="Status">
            <Select value={f.status} onChange={set('status')}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Title">
              <Input value={f.title} onChange={set('title')} maxLength={200} />
            </Field>
          </div>
          <div className="sm:col-span-2">
            {isSA ? (
              <Field
                label="Visible in"
                hint="A branch course is shown only to that branch's admin, trainers and students."
              >
                <Select value={f.branchId} onChange={set('branchId')}>
                  <option value="">All branches</option>
                  {branches.data?.map((b) => (
                    <option key={b.id} value={b.id}>
                      Only {b.code} · {b.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <p className="text-xs text-muted">
                This course belongs to your branch. Other branches and their students will not see it.
              </p>
            )}
          </div>
          <Field label="Base fee (₹)">
            <Input type="number" min="0" step="0.01" value={f.baseFee} onChange={set('baseFee')} />
          </Field>
          <Field label="Duration (days)">
            <Input type="number" min="1" value={f.durationDays} onChange={set('durationDays')} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Description">
              <Input value={f.description} onChange={set('description')} maxLength={2000} />
            </Field>
          </div>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || !f.code || f.title.trim().length < 2 || f.baseFee === ''}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const;

export type BatchForm = {
  id?: string;
  branchId: string;
  code: string;
  name: string;
  startDate: string;
  endDate: string;
  capacity: string;
  days: string[];
  start: string;
  end: string;
  status: string;
  courseIds: string[];
  /** Student app se seedha kharid (poori fees) */
  onlineAdmission: boolean;
  onlineFeePlanId: string;
};

/** Batch create/edit. Branch scope backend check karta hai (doosri branch = 403). */
export function BatchModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: BatchForm;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const courses = useLoad(
    () =>
      api<Paged<{ id: string; code: string; title: string; status: string; branchId: string | null }>>(
        '/courses?pageSize=100',
      ).then((r) => r.data),
    [],
  );
  const plans = useLoad(
    () =>
      f.id && f.courseIds.length
        ? Promise.all(
            f.courseIds.map((c) =>
              api<{ data: { id: string; name: string; totalAmount: string; isActive: boolean }[] }>(
                `/fee-plans?courseId=${c}`,
              ).then((r) => r.data),
            ),
          ).then((x) => x.flat().filter((p) => p.isActive))
        : Promise.resolve([]),
    [f.id, f.courseIds.join(',')],
  );
  const set = (k: keyof BatchForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const toggle = (k: 'days' | 'courseIds', v: string) =>
    setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] });

  const missing = [
    !f.branchId && 'Branch',
    f.name.trim().length < 2 && 'Name (at least 2 letters)',
    !f.startDate && 'Start date',
  ].filter(Boolean) as string[];

  async function save() {
    setBusy(true);
    setError('');
    const schedule = f.days.length && f.start && f.end ? { days: f.days, start: f.start, end: f.end } : undefined;
    const common = {
      name: f.name.trim(),
      ...(f.endDate ? { endDate: f.endDate } : {}),
      ...(f.capacity ? { capacity: Number(f.capacity) } : {}),
      ...(schedule ? { schedule } : {}),
      courseIds: f.courseIds,
    };
    const online = { onlineAdmission: f.onlineAdmission, onlineFeePlanId: f.onlineFeePlanId || null };
    try {
      let id = f.id;
      if (id) {
        await api(`/batches/${id}`, { method: 'PATCH', body: { ...common, ...online, status: f.status } });
      } else {
        const r = await api<{ data: { id: string } }>('/batches', {
          method: 'POST',
          body: { ...common, branchId: f.branchId, startDate: f.startDate },
        });
        id = r.data.id;
      }
      toast(f.id ? 'Batch updated' : 'Batch created');
      onSaved(id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open wide title={f.id ? `Batch edit: ${f.code}` : 'New batch'} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Branch">
            <Select value={f.branchId} onChange={set('branchId')} disabled={!!f.id}>
              <option value="">Select</option>
              {branches.data?.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Code">
            <Input
              value={f.id ? f.code : ''}
              placeholder={
                f.courseIds.length
                  ? `Auto: ${courses.data?.find((c) => c.id === f.courseIds[0])?.code ?? 'COURSE'}-01, -02…`
                  : 'Auto: BATCH-01 (or link a course)'
              }
              disabled
            />
          </Field>
          <Field label="Name">
            <Input value={f.name} onChange={set('name')} maxLength={120} />
          </Field>
          <Field label="Start date">
            <Input type="date" value={f.startDate} onChange={set('startDate')} disabled={!!f.id} />
          </Field>
          <Field label="End date">
            <Input type="date" value={f.endDate} onChange={set('endDate')} />
          </Field>
          <Field label="Capacity">
            <Input type="number" min="1" value={f.capacity} onChange={set('capacity')} />
          </Field>
          <Field label="Class start">
            <Input type="time" value={f.start} onChange={set('start')} />
          </Field>
          <Field label="Class end">
            <Input type="time" value={f.end} onChange={set('end')} />
          </Field>
          {f.id && (
            <Field label="Status">
              <Select value={f.status} onChange={set('status')}>
                <option value="upcoming">Upcoming</option>
                <option value="running">Live</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
            </Field>
          )}
        </div>
        <Field label="Class days">
          <div className="flex flex-wrap gap-1">
            {DAYS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => toggle('days', d)}
                className={`rounded-md border px-2 py-1 text-xs ${f.days.includes(d) ? 'border-indigo bg-indigo text-white' : 'border-line'}`}
              >
                {d}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Courses">
          <div className="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
            {courses.data
              ?.filter((c) => c.status !== 'archived' || f.courseIds.includes(c.id))
              .filter((c) => !c.branchId || !f.branchId || c.branchId === f.branchId)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggle('courseIds', c.id)}
                  className={`rounded-md border px-2 py-1 text-xs ${f.courseIds.includes(c.id) ? 'border-indigo bg-indigo text-white' : 'border-line'}`}
                >
                  {c.code} · {c.title}
                </button>
              ))}
            {courses.data && courses.data.length === 0 && (
              <p className="text-xs text-muted">
                No courses yet. Add a course first (Courses → New course) before it can be linked to a batch. Students
                see a batch's course in the app only after it is linked here.
              </p>
            )}
          </div>
        </Field>
        {f.id && (
          <div className="rounded-lg border border-line p-3">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={f.onlineAdmission}
                onChange={(e) => setF({ ...f, onlineAdmission: e.target.checked })}
              />
              Online admission (students can buy this batch in the app)
            </label>
            <p className="mt-1 text-xs text-muted">
              The student pays the full fee online and is added to the batch immediately. The branch needs an active
              payment gateway (Settings → Payment gateway).
            </p>
            <Field label="Price (fee plan, full amount is charged)">
              <Select value={f.onlineFeePlanId} onChange={(e) => setF({ ...f, onlineFeePlanId: e.target.value })}>
                <option value="">Select</option>
                {plans.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · Rs. {p.totalAmount}
                  </option>
                ))}
              </Select>
            </Field>
            {f.onlineAdmission && !f.onlineFeePlanId && (
              <p className="text-xs text-danger">Choose a fee plan to turn on online admission.</p>
            )}
            {plans.data && plans.data.length === 0 && (
              <p className="text-xs text-muted">
                No active fee plan for this batch&apos;s courses. Add one in Fees first.
              </p>
            )}
          </div>
        )}
        {!f.id && missing.length > 0 && <p className="text-xs text-muted">To save, fill in: {missing.join(', ')}.</p>}
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy || !f.branchId || f.name.trim().length < 2 || !f.startDate}>
            Save
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export const emptyBatch = (): BatchForm => ({
  branchId: '',
  code: '',
  name: '',
  startDate: '',
  endDate: '',
  capacity: '',
  days: [],
  start: '',
  end: '',
  status: 'upcoming',
  courseIds: [],
  onlineAdmission: false,
  onlineFeePlanId: '',
});
