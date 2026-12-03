import type { NestExpressApplication } from '@nestjs/platform-express';
import { advanceBatchStatuses } from '../src/batches/batch-status';
import { PrismaService } from '../src/database/prisma.service';
import { localYmd } from '../src/fees/local-time';
import { addDays, parseYmd } from '../src/fees/money';
import { HolidaysAnnouncementsService } from '../src/operations/holidays-announcements.service';
import { JOBS, JobRunner } from '../src/scheduler/job-runner.service';
import { RemindersService } from '../src/scheduler/reminders.service';
import { createTestApp, createUser, createWorld, http, login, type World } from './fixtures';

type Tokens = { accessToken: string; refreshToken: string };
const auth = (t: Tokens) => ({ Authorization: `Bearer ${t.accessToken}` });
const rnd = () => Math.floor(Math.random() * 1e8);
const day = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/**
 * Phase 10 step 2: scheduler jobs. Cron tests mein band hai (SCHEDULER_ENABLED=false);
 * yahan jobs seedha call hote hain, `now` ke saath.
 */
describe('Phase 10 scheduler (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let runner: JobRunner;
  let reminders: RemindersService;
  let announcements: HolidaysAnnouncementsService;
  let W: World;
  let saId: string, baAId: string, baBId: string, trainerId: string;
  let sa: Tokens, ba: Tokens, tr: Tokens;
  let batchA: string, s1: string, s2: string;
  let installments: { id: string; seq: number }[];

  const api = (method: 'get' | 'post' | 'patch', path: string, t: Tokens) =>
    http(app)[method](`/api/v1${path}`).set(auth(t));
  const notes = (userId: string, templateKey: string) =>
    prisma.notification.findMany({ where: { userId, templateKey } });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    runner = app.get(JobRunner);
    reminders = app.get(RemindersService);
    announcements = app.get(HolidaysAnnouncementsService);
    W = await createWorld(prisma, 'sch');

    const saU = await createUser(prisma, W, 'super_admin');
    const baAU = await createUser(prisma, W, 'branch_admin', W.branchA);
    const baBU = await createUser(prisma, W, 'branch_admin', W.branchB);
    const trU = await createUser(prisma, W, 'trainer', W.branchA);
    await prisma.staffProfile.create({
      data: {
        userId: trU.id,
        instituteId: W.instituteId,
        staffType: 'trainer',
        fullName: 'Sched Trainer',
        employeeCode: `E${rnd()}`,
      },
    });
    [saId, baAId, baBId, trainerId] = [saU.id, baAU.id, baBU.id, trU.id];
    [sa, ba, tr] = await Promise.all([saU, baAU, trU].map((u) => login(app, W, u)));

    const course = (
      await api('post', '/courses', sa)
        .send({ code: `SC${rnd()}`, title: 'Scheduler Course', baseFee: 9000, status: 'published' })
        .expect(201)
    ).body.data.id as string;
    const batch = async (branchId: string) => {
      const id = (
        await api('post', '/batches', sa)
          .send({
            branchId,
            code: `S${rnd()}`.slice(0, 8),
            name: `Sched batch ${branchId === W.branchA ? 'A' : 'B'}`,
            startDate: day(-3),
            capacity: 10,
            courseIds: [course],
          })
          .expect(201)
      ).body.data.id as string;
      await api('patch', `/batches/${id}`, sa).send({ status: 'running' }).expect(200);
      return id;
    };
    batchA = await batch(W.branchA);
    const batchB = await batch(W.branchB);
    await api('post', `/batches/${batchA}/trainers`, sa).send({ trainerId }).expect(201);

    const plan = (
      await api('post', '/fee-plans', sa)
        .send({
          courseId: course,
          name: '3 EMI',
          totalAmount: 9000,
          installments: [
            { seq: 1, dueAfterDays: 0, amount: 3000 },
            { seq: 2, dueAfterDays: 30, amount: 3000 },
            { seq: 3, dueAfterDays: 60, amount: 3000 },
          ],
        })
        .expect(201)
    ).body.data.id as string;

    const student = async (branchId: string, batchId: string) => {
      const id = (
        await api('post', '/students', sa)
          .send({
            branchId,
            fullName: 'Sched Student',
            phone: `+9195${String(rnd()).padStart(8, '0')}`,
          })
          .expect(201)
      ).body.data.student.id as string;
      await api('post', '/enrollments', sa)
        .send({ studentId: id, batchId, feePlanId: plan })
        .expect(201);
      await prisma.user.update({ where: { id }, data: { status: 'active' } });
      return id;
    };
    s1 = await student(W.branchA, batchA);
    s2 = await student(W.branchB, batchB);
    installments = await prisma.feeInstallment.findMany({
      where: { feeAccount: { enrollment: { studentId: s1 } } },
      select: { id: true, seq: true },
      orderBy: { seq: 'asc' },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('a scheduled announcement is notified once when its time comes', async () => {
    const at = new Date(Date.now() + 5 * 60_000).toISOString();
    const res = await api('post', '/announcements', sa)
      .send({
        scope: 'branch',
        branchId: W.branchA,
        title: 'Holiday on Friday',
        body: 'Closed.',
        publishAt: at,
      })
      .expect(201);
    const id = res.body.data.id as string;
    expect(await notes(s1, 'announcement.new')).toHaveLength(0);

    // Abhi time nahi aaya: job kuch nahi bhejta
    await announcements.publishDue();
    expect(await notes(s1, 'announcement.new')).toHaveLength(0);

    await prisma.announcement.update({
      where: { id },
      data: { publishAt: new Date(Date.now() - 1000) },
    });
    expect(await announcements.publishDue()).toBeGreaterThanOrEqual(1);
    const got = await notes(s1, 'announcement.new');
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ title: 'Holiday on Friday', branchId: W.branchA });
    expect(await notes(s2, 'announcement.new')).toHaveLength(0);

    // Dobara chalaane par duplicate nahi
    await announcements.publishDue();
    expect(await notes(s1, 'announcement.new')).toHaveLength(1);
    const a = await prisma.announcement.findUniqueOrThrow({ where: { id } });
    expect(a.notifiedAt).not.toBeNull();

    // Turant publish wala announcement scheduler dobara nahi bhejta
    await api('post', '/announcements', sa)
      .send({ scope: 'branch', branchId: W.branchA, title: 'Right now', body: 'Now.' })
      .expect(201);
    await announcements.publishDue();
    const now = await prisma.notification.count({ where: { userId: s1, title: 'Right now' } });
    expect(now).toBe(1);
  });

  it('fee reminders: due soon, due today, overdue (student) + branch summary (BA), no repeats', async () => {
    const now = new Date();
    const t0 = parseYmd(localYmd('Asia/Kolkata', now));
    const [i1, i2, i3] = installments;
    await prisma.feeInstallment.update({
      where: { id: i1.id },
      data: { dueDate: addDays(t0, -7) },
    });
    await prisma.feeInstallment.update({ where: { id: i2.id }, data: { dueDate: t0 } });
    await prisma.feeInstallment.update({ where: { id: i3.id }, data: { dueDate: addDays(t0, 3) } });

    await reminders.feeReminders(now);

    const soon = await notes(s1, 'fee.due_soon');
    const today = await notes(s1, 'fee.due_today');
    const overdue = await notes(s1, 'fee.overdue');
    expect([soon.length, today.length, overdue.length]).toEqual([1, 1, 1]);
    expect(today[0].title).toBe('Fee due today');
    expect(today[0].body).toBe('Rs. 3000.00 for Sched batch A is due today.');
    expect(overdue[0].body).toContain('Please pay as soon as possible.');
    expect(soon[0]).toMatchObject({ branchId: W.branchA, type: 'fee_due' });

    const alertA = await notes(baAId, 'fee.pending_alert');
    expect(alertA).toHaveLength(1);
    expect(alertA[0].body).toBe('1 overdue installment(s) in Branch A, total Rs. 3000.00.');
    expect(await notes(baBId, 'fee.pending_alert')).toHaveLength(0);
    // SA ko branch summary nahi (sirf branch_admin maanga)
    expect(await notes(saId, 'fee.pending_alert')).toHaveLength(0);
    // Doosri branch ka student: pehli EMI aaj due (dueAfterDays 0) -> apna reminder, branch B tag
    const s2Today = await notes(s2, 'fee.due_today');
    expect(s2Today.map((n) => n.branchId)).toEqual([W.branchB]);
    expect(s2Today[0].body).toBe('Rs. 3000.00 for Sched batch B is due today.');
    expect(await notes(s2, 'fee.overdue')).toHaveLength(0);

    // Usi din dobara chale -> kuch naya nahi
    expect(await reminders.feeReminders(now)).toBe(0);
    expect(await notes(s1, 'fee.overdue')).toHaveLength(1);
  });

  it('class and test reminders go out within 60 minutes of the start, once', async () => {
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    const later = new Date(Date.now() + 3 * 3_600_000).toISOString();
    await api('post', '/lms/lectures', tr)
      .send({ batchId: batchA, title: 'Arrays Live', scheduledAt: soon })
      .expect(201);
    await api('post', '/lms/lectures', tr)
      .send({ batchId: batchA, title: 'Later Class', scheduledAt: later })
      .expect(201);

    await reminders.classReminders();
    const st = await notes(s1, 'class.upcoming');
    expect(st.map((n) => n.title)).toEqual(['Class starting soon']);
    expect(st[0].body).toMatch(/^Arrays Live starts at /);
    expect(await notes(trainerId, 'class.upcoming')).toHaveLength(1);
    expect(await notes(s2, 'class.upcoming')).toHaveLength(0);

    await reminders.classReminders();
    expect(await notes(s1, 'class.upcoming')).toHaveLength(1);
  });

  it('job runner records runs, alerts Super Admin on failure, and never runs a job twice at once', async () => {
    const ok = await runner.execute(JOBS.classes, async () => 7);
    expect(ok).toEqual({ status: 'success', processed: 7 });

    const bad = await runner.execute(JOBS.fees, async () => {
      throw new Error('boom');
    });
    expect(bad).toEqual({ status: 'failed', error: 'boom' });
    const alert = await notes(saId, 'system.job_failed');
    expect(alert).toHaveLength(1);
    expect(alert[0].body).toContain('fees.reminders');

    // Do ek saath: ek chalega, doosra lock ki wajah se skip
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const first = runner.execute(JOBS.announcements, async () => {
      await gate;
      return 1;
    });
    await new Promise((r) => setTimeout(r, 300));
    const second = await runner.execute(JOBS.announcements, async () => 2);
    release();
    expect(second).toEqual({ status: 'skipped' });
    expect(await first).toEqual({ status: 'success', processed: 1 });

    // Admin view: sirf Super Admin
    const res = await api('get', '/system/jobs', sa).expect(200);
    expect(res.body.data.enabled).toBe(false);
    const fees = res.body.data.jobs.find((j: { job: string }) => j.job === 'fees.reminders');
    expect(fees.lastFailure.error).toBe('boom');
    await api('get', '/system/jobs', ba).expect(403);
    await api('get', '/system/jobs', tr).expect(403);
  });
  it('batch status follows its dates: created live = running, auto upcoming -> running -> completed', async () => {
    const make = async (startDate: string, endDate?: string) =>
      (
        await api('post', '/batches', sa)
          .send({
            branchId: W.branchA,
            code: `T${rnd()}`.slice(0, 8),
            name: 'Auto status',
            startDate,
            endDate,
          })
          .expect(201)
      ).body.data as { id: string; status: string };

    expect((await make(day(0))).status).toBe('running');
    expect((await make(day(-10), day(-2))).status).toBe('completed');
    const future = await make(day(2), day(5));
    expect(future.status).toBe('upcoming');

    const status = async () =>
      (await prisma.batch.findUniqueOrThrow({ where: { id: future.id } })).status;
    await advanceBatchStatuses(prisma);
    expect(await status()).toBe('upcoming');
    await advanceBatchStatuses(prisma, new Date(Date.now() + 2 * 86_400_000));
    expect(await status()).toBe('running');
    await advanceBatchStatuses(prisma, new Date(Date.now() + 6 * 86_400_000));
    expect(await status()).toBe('completed');

    // cancelled kabhi nahi badalta
    const c = await make(day(3));
    await api('patch', `/batches/${c.id}`, sa).send({ status: 'cancelled' }).expect(200);
    await advanceBatchStatuses(prisma, new Date(Date.now() + 5 * 86_400_000));
    expect((await prisma.batch.findUniqueOrThrow({ where: { id: c.id } })).status).toBe(
      'cancelled',
    );
  });
});
