/**
 * NAYA TENANT (institute) jodna - SaaS onboarding ka local, safe tareeka.
 * Public API se institute nahi banta (koi bhi random institute na bana sake).
 * Platform admin panel aane tak yeh script hi rasta hai.
 *
 * Chalana (folder: apps\backend):
 *   npx tsx prisma/create-institute.ts
 * Phir us institute ka Super Admin:
 *   npx tsx prisma/create-super-admin.ts   (slug wahi daalein)
 */
import { createInterface } from 'node:readline';
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { syncPermissionsAndRoles } from '../src/database/seed-core';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/;
const CODE_RE = /^[A-Z0-9]{2,10}$/;

async function main(): Promise<void> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
  });
  const rl = createInterface({ input: process.stdin, terminal: false });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (q: string): Promise<string> => {
    process.stdout.write(q);
    const r = await lines.next();
    return r.done ? '' : String(r.value).trim();
  };
  try {
    const name = await ask('Institute ka naam (jaise "Bright Future Academy"): ');
    if (name.length < 2 || name.length > 150) throw new Error('Naam 2-150 characters ka ho');
    const slug = (await ask('Login slug (chhote letters, jaise bright-future): ')).toLowerCase();
    if (!SLUG_RE.test(slug)) throw new Error('Slug: sirf a-z, 0-9 aur "-" (2-60 characters)');
    const branchName = await ask('Pehli branch ka naam: ');
    if (branchName.length < 2 || branchName.length > 120) throw new Error('Branch naam sahi nahi');
    const branchCode = ((await ask('Branch code [BR01]: ')) || 'BR01').toUpperCase();
    if (!CODE_RE.test(branchCode)) throw new Error('Branch code: 2-10 letters/numbers');

    const inst = await prisma.$transaction(async (tx) => {
      if (await tx.institute.findUnique({ where: { slug } })) {
        throw new Error(`Slug "${slug}" pehle se kisi institute ka hai`);
      }
      await syncPermissionsAndRoles(tx);
      const created = await tx.institute.create({ data: { name, slug } });
      await tx.instituteSettings.create({ data: { instituteId: created.id } });
      const branch = await tx.branch.create({
        data: { instituteId: created.id, code: branchCode, name: branchName },
      });
      await tx.auditLog.create({
        data: {
          instituteId: created.id,
          branchId: branch.id,
          action: 'platform.institute_created',
          entityType: 'institute',
          entityId: created.id,
          afterValue: { name, slug, branchCode },
        },
      });
      return created;
    });
    process.stdout.write(`\nInstitute ban gaya: ${inst.name} (slug: ${inst.slug})\n`);
    process.stdout.write('Ab iska Super Admin: npx tsx prisma/create-super-admin.ts\n');
  } finally {
    rl.close();
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`FAILED: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
