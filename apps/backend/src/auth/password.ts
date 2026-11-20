import * as argon2 from 'argon2';
import { randomInt } from 'node:crypto';

/**
 * Password hashing: Argon2id (OWASP recommended).
 * 19 MiB memory, 2 iterations, 1 lane = OWASP minimum, 8 GB RAM PC ke liye halka.
 * Plain password kabhi save ya log nahi hota.
 */
const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, OPTIONS);
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

/** Password policy: kam se kam 10 characters, letter + number dono. */
export function passwordProblems(plain: string): string[] {
  const problems: string[] = [];
  if (plain.length < 10) problems.push('at least 10 characters');
  if (plain.length > 128) problems.push('at most 128 characters');
  if (!/[A-Za-z]/.test(plain)) problems.push('at least one letter');
  if (!/\d/.test(plain)) problems.push('at least one number');
  return problems;
}

/** Strong random password (confusing characters jaise 0/O, 1/l nahi). */
export function generatePassword(length = 16): string {
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const upper = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = lower + upper + digits;
  const pick = (set: string) => set[randomInt(set.length)];
  const chars = [pick(lower), pick(upper), pick(digits)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
