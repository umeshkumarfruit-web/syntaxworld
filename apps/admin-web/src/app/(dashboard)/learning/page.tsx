'use client';

import { useState } from 'react';
import { Skeleton, Tabs } from '@/components/ui/overlay';
import { Alert, Button, Card, Field, PageTitle, Select, Table, Td } from '@/components/ui';
import { api, type Paged, qs } from '@/lib/api';
import { downloadCsv } from '@/lib/csv';
import { useMe } from '@/lib/session-context';
import type { Branch } from '@/lib/types';
import { useLoad } from '@/lib/use-load';

type BranchRow = {
  branch: { id: string; code: string; name: string };
  activeStudents: number;
  learnersActiveLast7Days: number;
  batchLessonsPublished: number;
  testsPublished: number;
  testAttempts: number;
  averageTestPercent: string | null;
  assignmentsPublished: number;
  submissions: number;
  submissionsReviewed: number;
  courseCompletions: number;
  certificatesIssued: number;
};
type CourseRow = {
  course: { id: string; code: string; title: string; status: string };
  enrolledStudents: number;
  completions: number;
  completionRate: number;
  testAttempts: number;
  averageTestPercent: string | null;
  assignmentsPublished: number;
  submissions: number;
};

const pct = (v: string | number | null) => (v == null ? '-' : `${Number(v).toFixed(1)}%`);

/** Read-only learning (LMS) reports. Branch Admins see only their branches (enforced by the API). */
export default function LearningReportsPage() {
  const me = useMe();
  const isSA = me.branchScope === 'all';
  const [tab, setTab] = useState<'branches' | 'courses'>('branches');
  const [branchId, setBranchId] = useState('');
  const branches = useLoad(() => api<Paged<Branch>>('/branches?pageSize=100').then((r) => r.data), []);
  const q = qs(branchId ? { branchId } : {});
  const summary = useLoad(() => api<{ data: BranchRow[] }>(`/lms/reports/summary${q}`).then((r) => r.data), [q]);
  const courses = useLoad(() => api<{ data: CourseRow[] }>(`/lms/reports/courses${q}`).then((r) => r.data), [q]);

  function exportCsv() {
    if (tab === 'branches' && summary.data) {
      downloadCsv(
        'learning-branch-report',
        [
          'Code',
          'Branch',
          'Active students',
          'Active learners (7 days)',
          'Lessons',
          'Tests',
          'Attempts',
          'Average %',
          'Assignments',
          'Submissions',
          'Reviewed',
          'Completions',
          'Certificates',
        ],
        summary.data.map((r) => [
          r.branch.code,
          r.branch.name,
          r.activeStudents,
          r.learnersActiveLast7Days,
          r.batchLessonsPublished,
          r.testsPublished,
          r.testAttempts,
          r.averageTestPercent,
          r.assignmentsPublished,
          r.submissions,
          r.submissionsReviewed,
          r.courseCompletions,
          r.certificatesIssued,
        ]),
      );
    } else if (courses.data) {
      downloadCsv(
        'learning-course-report',
        [
          'Code',
          'Course',
          'Enrolled',
          'Completions',
          'Completion %',
          'Attempts',
          'Average %',
          'Assignments',
          'Submissions',
        ],
        courses.data.map((r) => [
          r.course.code,
          r.course.title,
          r.enrolledStudents,
          r.completions,
          r.completionRate,
          r.testAttempts,
          r.averageTestPercent,
          r.assignmentsPublished,
          r.submissions,
        ]),
      );
    }
  }

  return (
    <>
      <PageTitle
        title="Learning reports"
        action={
          <Button variant="ghost" onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />
      <p className="-mt-4 mb-4 text-sm text-muted">
        Read-only view of course progress, tests, assignments and certificates. Trainers manage content in the mobile
        app.
      </p>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'branches', label: 'Branch-wise' },
          { key: 'courses', label: 'Course-wise' },
        ]}
      />
      {(isSA || (branches.data?.length ?? 0) > 1) && (
        <Field label="Branch">
          <Select className="mb-4 max-w-72" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            <option value="">All my branches</option>
            {branches.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} - {b.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {tab === 'branches' && (
        <Card>
          {summary.error && <Alert>{summary.error}</Alert>}
          {!summary.data ? (
            <Skeleton />
          ) : (
            <Table
              head={[
                'Branch',
                'Students',
                'Active (7d)',
                'Lessons',
                'Tests',
                'Attempts',
                'Avg score',
                'Assignments',
                'Submissions',
                'Reviewed',
                'Completions',
                'Certificates',
              ]}
              empty={summary.data.length === 0}
            >
              {summary.data.map((r) => (
                <tr key={r.branch.id}>
                  <Td>
                    <b>{r.branch.code}</b> {r.branch.name}
                  </Td>
                  <Td>{r.activeStudents}</Td>
                  <Td>{r.learnersActiveLast7Days}</Td>
                  <Td>{r.batchLessonsPublished}</Td>
                  <Td>{r.testsPublished}</Td>
                  <Td>{r.testAttempts}</Td>
                  <Td>{pct(r.averageTestPercent)}</Td>
                  <Td>{r.assignmentsPublished}</Td>
                  <Td>{r.submissions}</Td>
                  <Td>{r.submissionsReviewed}</Td>
                  <Td>{r.courseCompletions}</Td>
                  <Td>{r.certificatesIssued}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
      {tab === 'courses' && (
        <Card>
          {courses.error && <Alert>{courses.error}</Alert>}
          {!courses.data ? (
            <Skeleton />
          ) : (
            <Table
              head={[
                'Course',
                'Enrolled',
                'Completions',
                'Completion rate',
                'Attempts',
                'Avg score',
                'Assignments',
                'Submissions',
              ]}
              empty={courses.data.length === 0}
            >
              {courses.data.map((r) => (
                <tr key={r.course.id}>
                  <Td>
                    <b>{r.course.code}</b> {r.course.title}
                  </Td>
                  <Td>{r.enrolledStudents}</Td>
                  <Td>{r.completions}</Td>
                  <Td>{pct(r.completionRate)}</Td>
                  <Td>{r.testAttempts}</Td>
                  <Td>{pct(r.averageTestPercent)}</Td>
                  <Td>{r.assignmentsPublished}</Td>
                  <Td>{r.submissions}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </>
  );
}
