/**
 * Developer account banata hai (ya usi email ka password naya karta hai).
 * - Pehle roles/permissions sync karta hai, taaki naya "developer" role DB mein aa jaye.
 * - Password script khud strong random banati hai aur SIRF EK BAAR screen par dikhati hai.
 *
 * Chalana (folder: apps\backend):
 *   npx tsx prisma/create-developer.ts
 * Doosre database par (jaise local):
 *   $env:DOTENV_CONFIG_PATH=".env.local-db"; npx tsx prisma/create-developer.ts
 */
import { createInterface } from 'node:readline';
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { generatePassword, hashPassword } from '../src/auth/password';
import { syncPermissionsAndRoles } from '../src/database/seed-core';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

    await prisma.$transaction((tx) => syncPermissionsAndRoles(tx), { timeout: 120_000 });
    const devRole = await prisma.role.findFirstOrThrow({ where: { instituteId: null, key: 'developer' } });

    const email = (await ask('Developer ka email: ')).trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Email sahi nahi hai');

    const password = generatePassword(16);
    const passwordHash = await hashPassword(password);

    const existing = await prisma.user.findFirst({
      where: { instituteId: institute.id, email },
      select: { id: true, deletedAt: true, roles: { select: { roleId: true } } },
    });
    if (existing && !existing.roles.some((r) => r.roleId === devRole.id)) {
      throw new Error('Yeh email kisi aur account (admin/staff/student) ka hai. Developer ke liye alag email do.');
    }

    const action = await prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.user.update({
          where: { id: existing.id },
          data: { passwordHash, status: 'active', deletedAt: null, failedLoginCount: 0, lockedUntil: null },
        });
        await tx.authSession.updateMany({
          where: { userId: existing.id, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: 'developer_password_reset' },
        });
        await tx.auditLog.create({
          data: {
            instituteId: institute.id,
            action: 'bootstrap.developer_password_reset',
            entityType: 'user',
            entityId: existing.id,
            afterValue: { email },
          },
        });
        return 'Password naya ho gaya';
      }
      const u = await tx.user.create({
        data: { instituteId: institute.id, email, passwordHash, status: 'active' },
      });
      await tx.userRole.create({
        data: { instituteId: institute.id, userId: u.id, roleId: devRole.id, branchId: null },
      });
      await tx.auditLog.create({
        data: {
          instituteId: institute.id,
          action: 'bootstrap.developer_created',
          entityType: 'user',
          entityId: u.id,
          afterValue: { email, role: 'developer' },
        },
      });
      return 'Developer account ban gaya';
    });

    process.stdout.write('\n========================================================\n');
    process.stdout.write(` ${action}: ${email}  (institute: ${slug})\n`);
    process.stdout.write(' Password (SIRF EK BAAR dikhega, abhi safe likh lein):\n\n');
    process.stdout.write(`     ${password}\n\n`);
    process.stdout.write(' Login: admin panel > /login, phir menu mein "Developer console".\n');
    process.stdout.write('========================================================\n');
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`\nError: ${(e as Error).message}\n`);
  process.exit(1);
});
