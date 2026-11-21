/**
 * Institute ke timezone (default Asia/Kolkata) ke hisaab se din.
 * Cash closing "aaj ka din" IST mein hota hai, UTC mein nahi.
 */
const DAY_MS = 86_400_000;

function offsetMinutes(timeZone: string, at: Date): number {
  const name =
    new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
  if (!m) return 0;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

/** Is waqt institute ke timezone mein kaunsi tareekh hai: "YYYY-MM-DD" */
export function localYmd(timeZone: string, at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** Local din "YYYY-MM-DD" ka UTC range [start, end) */
export function localDayRange(timeZone: string, ymd: string): { start: Date; end: Date } {
  const midnightUtc = Date.parse(`${ymd}T00:00:00.000Z`);
  const off = offsetMinutes(timeZone, new Date(midnightUtc + 12 * 3_600_000));
  const start = new Date(midnightUtc - off * 60_000);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

export function localDateTime(timeZone: string, at: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(at);
}

/** Institute timezone mein "HH:MM" (24 ghante) */
export function localHm(timeZone: string, at: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

/** Local din + "HH:MM" -> UTC instant */
export function localToUtc(timeZone: string, ymd: string, hm: string): Date {
  const [h, m] = hm.split(':').map(Number);
  return new Date(localDayRange(timeZone, ymd).start.getTime() + (h * 60 + m) * 60_000);
}
