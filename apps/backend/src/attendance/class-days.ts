/**
 * Batch timetable (schedule.days) se: kis din class hai. Attendance sirf class wale din lagti hai.
 * Timetable mein din set nahi toh roz class (trainer mark kar sake). Din set hain toh sirf unhi din.
 */
export const WEEKDAY_KEYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

type BatchDays = { schedule: unknown; startDate: Date; endDate: Date | null };

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** 'YYYY-MM-DD' -> 'MON' ... */
export const weekdayOf = (day: string): WeekdayKey =>
  WEEKDAY_KEYS[new Date(`${day}T00:00:00.000Z`).getUTCDay()];

export function scheduleDays(schedule: unknown): string[] {
  const days = (schedule as { days?: unknown } | null)?.days;
  return Array.isArray(days) ? days.filter((d): d is string => typeof d === 'string') : [];
}

export function isClassDay(b: BatchDays, day: string): boolean {
  if (day < ymd(b.startDate) || (b.endDate && day > ymd(b.endDate))) return false;
  const days = scheduleDays(b.schedule);
  return !days.length || days.includes(weekdayOf(day));
}

/** from..to (dono shamil) ki saari tareekhein */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  while (d <= end && out.length < 400) {
    out.push(ymd(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
