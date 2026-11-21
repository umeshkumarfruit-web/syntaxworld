import { Prisma } from '../generated/prisma/client';

/**
 * Paise ka hisaab hamesha Decimal mein (JS number kabhi nahi - 0.1 + 0.2 wali galti nahi).
 * API mein amount string "24000.00" jaata hai.
 */
export type Money = Prisma.Decimal;

export const money = (v: string | number | Money): Money => new Prisma.Decimal(v);
export const ZERO = money(0);

/** 2 decimal tak, half-up (₹ paise) */
export const round2 = (v: Money): Money => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export const fmt = (v: Money): string => v.toFixed(2);

export const minMoney = (a: Money, b: Money): Money => (a.lt(b) ? a : b);

const DAY_MS = 86_400_000;

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** DB DATE column -> "YYYY-MM-DD" */
export const ymd = (d: Date): string => d.toISOString().slice(0, 10);

/** "YYYY-MM-DD" -> UTC midnight Date */
export const parseYmd = (s: string): Date => new Date(`${s}T00:00:00.000Z`);

export function daysBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}
