import { eachDay, isClassDay, weekdayOf } from './class-days';

const batch = (days: string[] | null, start = '2026-12-01', end: string | null = null) => ({
  schedule: days ? { days, start: '07:00' } : null,
  startDate: new Date(`${start}T00:00:00.000Z`),
  endDate: end ? new Date(`${end}T00:00:00.000Z`) : null,
});

describe('class days (batch timetable)', () => {
  it('weekday of a date', () => {
    expect(weekdayOf('2026-12-04')).toBe('FRI');
    expect(weekdayOf('2026-12-06')).toBe('SUN');
  });

  it('class only on timetable days', () => {
    const b = batch(['MON', 'WED', 'FRI']);
    expect(isClassDay(b, '2026-12-04')).toBe(true); // Fri
    expect(isClassDay(b, '2026-12-05')).toBe(false); // Sat
    expect(isClassDay(b, '2026-12-07')).toBe(true); // Mon
  });

  it('no class outside batch dates', () => {
    const b = batch(['FRI'], '2026-12-05', '2026-12-20');
    expect(isClassDay(b, '2026-12-04')).toBe(false); // before start
    expect(isClassDay(b, '2026-12-11')).toBe(true);
    expect(isClassDay(b, '2026-12-25')).toBe(false); // after end
  });

  it('no timetable days -> class every day', () => {
    // no timetable days = class every day
    expect(isClassDay(batch([]), '2026-12-04')).toBe(true);
    expect(isClassDay(batch(null), '2026-12-04')).toBe(true);
  });

  it('eachDay is inclusive', () => {
    expect(eachDay('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });
});
