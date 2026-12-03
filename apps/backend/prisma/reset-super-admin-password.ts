/**
 * SERVER-SIDE RECOVERY: Super Admin password bhool gaye to naya password.
 * - Sirf Super Admin account ke liye (baaki log app mein "Send reset link" / Super Admin se)
 * - Naya strong random password script banati hai aur SIRF EK BAAR aapki screen par dikhati hai.
 *   Kahin save/log nahi hota. Saare purane sessions band, login lock hat jaata hai.
 *
 * Chalana (folder: apps\backend, apni PowerShell window mein):
 *   npx tsx prisma/reset-super-admin-password.ts
 */
import { createInterface } from 'node:readline';
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { generatePassword, hashPassword } from '../src/auth/password';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

async function main(): Promise<void> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
  });
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string): Promise<string> => {
    process.stdout.write(q);
    const r = await lines.next();
    return r.done ? '' : String(r.value);
  };
  try {
    const slug = (await ask('Institute slug [syntax-world]: ')).trim() || 'syntax-world';
    const institute = await prisma.institute.findUnique({ where: { slug } });
    if (!institute) throw new Error(`Institute "${slug}" nahi mila`);

    const email = (await ask('Super Admin ka email: ')).trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: {
        instituteId: institute.id,
        email,
        deletedAt: null,
        roles: { some: { role: { key: 'super_admin' } } },
      },
      select: { id: true, email: true, status: true },
    });
    if (!user) throw new Error('Is email ka Super Admin is institute mein nahi mila');
    if (user.status !== 'active') {
      throw new Error('Yeh account blocked hai. Kisi active Super Admin se unblock karwayein');
    }

    const password = generatePassword(16);
    const passwordHash = await hashPassword(password);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await tx.authSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          instituteId: institute.id,
          actorUserId: null,
          action: 'bootstrap.super_admin_password_reset',
          entityType: 'user',
          entityId: user.id,
        },
      });
    });

    process.stdout.write('\n========================================================\n');
    process.stdout.write(` Password reset ho gaya: ${user.email}\n`);
    process.stdout.write(` Naya password (SIRF EK BAAR dikhega, abhi kahin safe likh lein):\n\n`);
    process.stdout.write(`     ${password}\n\n`);
    process.stdout.write(' Yeh password kisi ko na bhejein (Claude ko bhi nahi).\n');
    process.stdout.write(' Login ke baad ise badal sakte hain (change-password).\n');
    process.stdout.write('========================================================\n');
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`\nRUKA: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
