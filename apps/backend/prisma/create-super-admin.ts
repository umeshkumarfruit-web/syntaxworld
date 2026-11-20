/**
 * ONE-TIME SETUP: kisi institute ka pehla Super Admin banata hai.
 * - Sirf tab chalega jab us institute mein koi Super Admin NAHI hai (backdoor nahi ban sakta)
 * - Email aap type karte hain; password script khud strong random banati hai
 *   aur SIRF EK BAAR aapki screen par dikhati hai. Kahin save/log nahi hota.
 * - Koi default password nahi.
 *
 * Chalana (folder: apps\backend, apni PowerShell window mein):
 *   npx tsx prisma/create-super-admin.ts
 */
import { createInterface } from 'node:readline';
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { generatePassword, hashPassword } from '../src/auth/password';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function main(): Promise<void> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
  });
  // Line iterator: interactive typing aur piped input dono mein sahi chalta hai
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
    if (!institute) throw new Error(`Institute "${slug}" nahi mila. Pehle: npx prisma db seed`);

    const saRole = await prisma.role.findFirst({
      where: { instituteId: null, key: 'super_admin' },
    });
    if (!saRole) throw new Error('super_admin role nahi mila. Pehle: npx prisma db seed');

    const existingSa = await prisma.userRole.count({
      where: { instituteId: institute.id, roleId: saRole.id },
    });
    if (existingSa > 0) {
      throw new Error(
        'Is institute mein Super Admin pehle se hai. Naya Super Admin app ke andar se banega.',
      );
    }

    const email = (await ask('Super Admin ka email: ')).trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 254) throw new Error('Email sahi nahi hai');
    const taken = await prisma.user.findFirst({ where: { instituteId: institute.id, email } });
    if (taken) throw new Error('Yeh email is institute mein pehle se use ho raha hai');

    const password = generatePassword(16);
    const passwordHash = await hashPassword(password);

    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: { instituteId: institute.id, email, passwordHash, status: 'active' },
      });
      await tx.userRole.create({
        data: { instituteId: institute.id, userId: u.id, roleId: saRole.id, branchId: null },
      });
      await tx.auditLog.create({
        data: {
          instituteId: institute.id,
          actorUserId: null,
          action: 'bootstrap.super_admin_created',
          entityType: 'user',
          entityId: u.id,
          afterValue: { email, role: 'super_admin', scope: 'all_branches' },
        },
      });
      return u;
    });

    process.stdout.write('\n========================================================\n');
    process.stdout.write(` Super Admin ban gaya: ${user.email}\n`);
    process.stdout.write(` Password (SIRF EK BAAR dikhega, abhi kahin safe likh lein):\n\n`);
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
