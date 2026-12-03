import { localYmd } from '../fees/local-time';
import { parseYmd } from '../fees/money';
import type { PrismaService } from '../database/prisma.service';

type AutoStatus = 'upcoming' | 'running' | 'completed';

/** Dates ke hisaab se status: start aaj/pehle -> running, end beet gaya -> completed */
export function statusForDates(startDate: Date, endDate: Date | null, today: Date): AutoStatus {
  if (endDate && endDate < today) return 'completed';
  if (startDate <= today) return 'running';
  return 'upcoming';
}

/** Institute ke timezone mein aaj ki date (DB `date` column jaisi, UTC midnight) */
export async function instituteToday(
  prisma: PrismaService,
  instituteId: string,
  now = new Date(),
): Promise<Date> {
  const s = await prisma.instituteSettings.findUnique({
    where: { instituteId },
    select: { timezone: true },
  });
  return parseYmd(localYmd(s?.timezone ?? 'Asia/Kolkata', now));
}

/**
 * Scheduler job: upcoming -> running (startDate aa gayi), running -> completed (endDate beet gayi).
 * Cancelled / completed ko kabhi nahi chhoota.
 */
export async function advanceBatchStatuses(
  prisma: PrismaService,
  now = new Date(),
): Promise<number> {
  const institutes = await prisma.institute.findMany({
    select: { id: true, settings: { select: { timezone: true } } },
  });
  let changed = 0;
  for (const inst of institutes) {
    const today = parseYmd(localYmd(inst.settings?.timezone ?? 'Asia/Kolkata', now));
    const started = await prisma.batch.updateMany({
      where: {
        instituteId: inst.id,
        deletedAt: null,
        status: 'upcoming',
        startDate: { lte: today },
        OR: [{ endDate: null }, { endDate: { gte: today } }],
      },
      data: { status: 'running' },
    });
    const finished = await prisma.batch.updateMany({
      where: {
        instituteId: inst.id,
        deletedAt: null,
        status: { in: ['upcoming', 'running'] },
        endDate: { lt: today },
      },
      data: { status: 'completed' },
    });
    changed += started.count + finished.count;
  }
  return changed;
}
