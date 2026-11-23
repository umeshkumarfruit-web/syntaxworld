import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../config/env';
import { PrismaService } from '../../database/prisma.service';
import { OnlinePaymentsService } from './online-payments.service';

const EVERY_MS = 10 * 60_000;
/** Order bane itni der baad hi check (student abhi checkout par ho sakta hai) */
const MIN_AGE_MS = 15 * 60_000;
/** Itne purane order ko API se check karna band; seedha expired */
const MAX_AGE_MS = 72 * 3600_000;
const BATCH = 50;

/**
 * Pending online payments ko Razorpay se milana (webhook miss ho jaaye toh bhi paisa lag jaaye).
 * Har 10 min. Test env mein band. (Phase 10 mein @nestjs/schedule par shift hoga.)
 */
@Injectable()
export class OnlineReconcileJob implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OnlineReconcileJob.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly online: OnlinePaymentsService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => void this.tick(), EVERY_MS);
    this.timer.unref();
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(now = new Date()): Promise<{ checked: number; expired: number }> {
    if (this.running) return { checked: 0, expired: 0 };
    this.running = true;
    try {
      const expired = await this.prisma.gatewayOrder.updateMany({
        where: { status: 'created', createdAt: { lt: new Date(now.getTime() - MAX_AGE_MS) } },
        data: { status: 'expired' },
      });
      const due = await this.prisma.gatewayOrder.findMany({
        where: {
          status: { in: ['created', 'failed'] },
          createdAt: {
            lt: new Date(now.getTime() - MIN_AGE_MS),
            gt: new Date(now.getTime() - MAX_AGE_MS),
          },
          OR: [
            { lastCheckedAt: null },
            { lastCheckedAt: { lt: new Date(now.getTime() - EVERY_MS + 30_000) } },
          ],
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
      });
      let checked = 0;
      for (const o of due) {
        try {
          await this.online.reconcile(o.id);
          checked++;
        } catch (e) {
          this.logger.warn(`Reconcile failed for order ${o.id}: ${(e as Error).message}`);
        }
      }
      if (checked || expired.count) {
        this.logger.log(`Online payments reconciled: ${checked}, expired: ${expired.count}`);
      }
      return { checked, expired: expired.count };
    } finally {
      this.running = false;
    }
  }
}
