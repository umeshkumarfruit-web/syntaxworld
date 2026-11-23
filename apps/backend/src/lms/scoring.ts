import { Prisma } from '../generated/prisma/client';

/**
 * Backend-side evaluation (Phase 8). Uses Prisma.Decimal (decimal.js) - never float math for marks.
 *  - mcq_single / true_false: exactly the correct option -> full marks
 *  - mcq_multi: exact set match -> full marks (no partial credit)
 *  - wrong (something selected) -> minus negativeMarks; nothing selected -> 0
 *  - short_answer / long_answer: null = needs trainer review
 */
export type QType = 'mcq_single' | 'mcq_multi' | 'true_false' | 'short_answer' | 'long_answer';

export const isObjective = (t: QType) =>
  t === 'mcq_single' || t === 'mcq_multi' || t === 'true_false';

export interface ScoreInput {
  qtype: QType;
  marks: Prisma.Decimal | number | string;
  negativeMarks: Prisma.Decimal | number | string;
  correctOptionIds: string[];
  selectedOptionIds: string[];
}

export interface ScoreResult {
  isCorrect: boolean | null;
  marksAwarded: Prisma.Decimal | null;
}

const D = (v: Prisma.Decimal | number | string) => new Prisma.Decimal(v);

export function scoreAnswer(q: ScoreInput): ScoreResult {
  if (!isObjective(q.qtype)) return { isCorrect: null, marksAwarded: null };
  const selected = [...new Set(q.selectedOptionIds)];
  if (!selected.length) return { isCorrect: false, marksAwarded: D(0) };
  const correct = new Set(q.correctOptionIds);
  const ok = selected.length === correct.size && selected.every((id) => correct.has(id));
  return ok
    ? { isCorrect: true, marksAwarded: D(q.marks) }
    : { isCorrect: false, marksAwarded: D(q.negativeMarks).negated() };
}

export interface TotalInput {
  awarded: (Prisma.Decimal | null)[];
  totalMarks: Prisma.Decimal | number | string;
  passMarks: Prisma.Decimal | number | string | null;
}

export interface TotalResult {
  /** true when every answer has marks (no pending manual review) */
  complete: boolean;
  score: Prisma.Decimal;
  percentage: Prisma.Decimal;
  passed: boolean | null;
}

/** Total score is never below 0. Percentage rounded to 2 dp (half up). */
export function totalScore(t: TotalInput): TotalResult {
  const complete = t.awarded.every((a) => a !== null);
  let score = t.awarded.reduce<Prisma.Decimal>((acc, a) => (a ? acc.plus(a) : acc), D(0));
  if (score.isNegative()) score = D(0);
  const total = D(t.totalMarks);
  const percentage = total.isZero()
    ? D(0)
    : score.div(total).times(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const passed =
    !complete || t.passMarks === null ? null : score.greaterThanOrEqualTo(D(t.passMarks));
  return { complete, score: score.toDecimalPlaces(2), percentage, passed };
}

/** Server-side deadline: start + duration, never after closesAt. null = no time limit. */
export function attemptDeadline(
  startedAt: Date,
  durationMin: number | null,
  closesAt: Date | null,
): Date | null {
  const byDuration = durationMin ? new Date(startedAt.getTime() + durationMin * 60_000) : null;
  if (byDuration && closesAt) return byDuration < closesAt ? byDuration : closesAt;
  return byDuration ?? closesAt;
}

/** Grace for network latency when saving the last answer / submitting */
export const DEADLINE_GRACE_MS = 30_000;

/** Deterministic per-attempt shuffle (same order on every resume) */
export function seededShuffle<T>(items: T[], seed: string): T[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type DisplayState = 'draft' | 'scheduled' | 'active' | 'completed' | 'archived';

/** Test lifecycle shown to users: stored status + server time */
export function displayState(
  a: { status: string; opensAt: Date | null; closesAt: Date | null },
  now = new Date(),
): DisplayState {
  if (a.status === 'draft') return 'draft';
  if (a.status === 'archived') return 'archived';
  if (a.status === 'closed') return 'completed';
  if (a.opensAt && a.opensAt > now) return 'scheduled';
  if (a.closesAt && a.closesAt <= now) return 'completed';
  return 'active';
}
