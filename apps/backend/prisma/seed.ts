/**
 * Controlled seed - kitni bhi baar chalao, duplicate nahi banega (idempotent).
 *  1. Permissions (src/access/permission-catalog.ts se)
 *  2. 4 system roles + unki permissions (catalog se exact sync)
 *  3. Pehla tenant: Syntax World + settings + pehli branch (sirf agar pehle se nahi hai)
 * Koi user ya password YAHAN nahi banta. Super Admin: prisma/create-super-admin.ts
 *
 * Chalana:   npx prisma db seed
 * Test DB:   $env:DOTENV_CONFIG_PATH='.env.test'; npx prisma db seed
 */
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';
import { syncPermissionsAndRoles } from '../src/database/seed-core';

config({ path: process.env.DOTENV_CONFIG_PATH ?? '.env', quiet: true });

const FIRST_TENANT = {
  slug: 'syntax-world',
  name: 'Syntax World',
  branch: { code: 'BR01', name: 'Main Branch' },
};

async function main(): Promise<void> {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL as string, max: 2 }),
  });
  try {
    await prisma.$transaction(async (tx) => {
      // 1 + 2. Permissions aur 4 system roles (catalog se exact sync)
      await syncPermissionsAndRoles(tx);

      // 3. First tenant (create only - existing data/branding kabhi overwrite nahi)
      const existing = await tx.institute.findUnique({ where: { slug: FIRST_TENANT.slug } });
      if (!existing) {
        const inst = await tx.institute.create({
          data: { slug: FIRST_TENANT.slug, name: FIRST_TENANT.name },
        });
        await tx.instituteSettings.create({ data: { instituteId: inst.id } });
        await tx.branch.create({ data: { instituteId: inst.id, ...FIRST_TENANT.branch } });
        await tx.auditLog.create({
          data: {
            instituteId: inst.id,
            action: 'seed.institute_created',
            entityType: 'institute',
            entityId: inst.id,
          },
        });
      }
    });

    // Summary (koi secret nahi)
    const roles = await prisma.role.findMany({
      where: { instituteId: null },
      select: { key: true, _count: { select: { permissions: true } } },
      orderBy: { key: 'asc' },
    });
    const inst = await prisma.institute.findUnique({
      where: { slug: FIRST_TENANT.slug },
      select: { name: true, _count: { select: { branches: true } } },
    });
    process.stdout.write(`Permissions: ${await prisma.permission.count()}\n`);
    for (const r of roles)
      process.stdout.write(`Role ${r.key}: ${r._count.permissions} permissions\n`);
    process.stdout.write(`Institute: ${inst?.name} (${inst?._count.branches} branch)\n`);
    process.stdout.write('SEED OK\n');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  process.stderr.write(`SEED FAILED: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
