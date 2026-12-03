import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { PrismaService } from '../database/prisma.service';
import { localYmd } from '../fees/local-time';
import { NotificationsService } from '../notifications/notifications.service';

export const JOBS = {
  announcements: 'announcements.publish_due',
  fees: 'fees.reminders',
  classes: 'classes.reminders',
  batchStatus: 'batches.status_sync',
} as const;
export type JobName = (typeof JOBS)[keyof typeof JOBS];

export type JobResult =
  | { status: 'success'; processed: number }
  | { status: 'failed'; error: string }
  | { status: 'skipped' };

/**
 * Har cron job isi se chalta hai:
 *  - PostgreSQL advisory lock: do server instances ek job ek saath nahi chala sakte
 *  - har run `scheduled_job_runs` mein (running -> success / failed)
 *  - fail hone par Super Admin ko "Scheduled job failed" (din mein ek baar per job)
 * Lock ek interactive transaction par rehta hai (xact lock), kaam baaki connections par hota hai.
 */
@Injectable()
export class JobRunner {
  private readonly log = new Logger('Scheduler');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly notify: NotificationsService,
  ) {}

  get enabled(): boolean {
    return this.config.get('SCHEDULER_ENABLED', { infer: true });
  }

  /** Cron se: scheduler band ho to kuch nahi */
  async tick(job: JobName, work: () => Promise<number>): Promise<void> {
    if (!this.enabled) return;
    await this.execute(job, work);
  }

  async execute(job: JobName, work: () => Promise<number>): Promise<JobResult> {
    return this.prisma.$transaction(
      async (lockTx) => {
        const [row] = await lockTx.$queryRaw<{ ok: boolean }[]>`
          SELECT pg_try_advisory_xact_lock(hashtext(${`syntaxworld.job:${job}`})) AS ok`;
        if (!row?.ok) return { status: 'skipped' } as const;

        const run = await this.prisma.scheduledJobRun.create({
          data: { job, status: 'running' },
          select: { id: true },
        });
        try {
          const processed = await work();
          await this.prisma.scheduledJobRun.update({
            where: { id: run.id },
            data: { status: 'success', processed, finishedAt: new Date() },
          });
          return { status: 'success', processed } as const;
        } catch (e) {
          const error = (e instanceof Error ? e.message : String(e)).slice(0, 1000);
          this.log.error(`${job} failed: ${error}`);
          await this.prisma.scheduledJobRun.update({
            where: { id: run.id },
            data: { status: 'failed', error, finishedAt: new Date() },
          });
          await this.alertFailure(job).catch((err: unknown) =>
            this.log.error(`Could not send job failure alert: ${String(err)}`),
          );
          return { status: 'failed', error } as const;
        }
      },
      { timeout: 15 * 60_000, maxWait: 10_000 },
    );
  }

  private async alertFailure(job: JobName) {
    const day = localYmd('Asia/Kolkata');
    const institutes = await this.prisma.institute.findMany({
      where: { status: 'active' },
      select: { id: true },
    });
    for (const i of institutes) {
      await this.prisma.$transaction((tx) =>
        this.notify.send(tx, {
          template: 'system.job_failed',
          vars: { job },
          instituteId: i.id,
          to: { roles: ['super_admin'] },
          dedupeKey: `system.job_failed:${job}:${i.id}:${day}`,
        }),
      );
    }
  }

  /** GET /system/jobs: har job ka last run + last 20 runs */
  async overview() {
    const out = [];
    for (const job of Object.values(JOBS)) {
      const [recent, lastSuccess, lastFailure] = await Promise.all([
        this.prisma.scheduledJobRun.findMany({
          where: { job },
          orderBy: { startedAt: 'desc' },
          take: 20,
        }),
        this.prisma.scheduledJobRun.findFirst({
          where: { job, status: 'success' },
          orderBy: { startedAt: 'desc' },
          select: { startedAt: true },
        }),
        this.prisma.scheduledJobRun.findFirst({
          where: { job, status: 'failed' },
          orderBy: { startedAt: 'desc' },
          select: { startedAt: true, error: true },
        }),
      ]);
      out.push({
        job,
        lastSuccessAt: lastSuccess?.startedAt ?? null,
        lastFailure: lastFailure ?? null,
        recent: recent.map((r) => ({
          id: r.id.toString(),
          startedAt: r.startedAt,
          finishedAt: r.finishedAt,
          status: r.status,
          processed: r.processed,
          error: r.error,
        })),
      });
    }
    return { enabled: this.enabled, jobs: out };
  }
}
