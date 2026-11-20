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
import {
  PERMISSIONS,
  ROLE_KEYS,
  ROLE_NAMES,
  permissionsForRole,
} from '../src/access/permission-catalog';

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
      // 1. Permissions
      for (const p of PERMISSIONS) {
        await tx.permission.upsert({
          where: { key: p.key },
          create: { key: p.key, module: p.module, description: p.description },
          update: { module: p.module, description: p.description },
        });
      }
      const allPerms = await tx.permission.findMany({ select: { id: true, key: true } });
      const permId = new Map(allPerms.map((p) => [p.key, p.id]));

      // 2. System roles (institute_id NULL) + exact permission sync
      for (const key of ROLE_KEYS) {
        let role = await tx.role.findFirst({ where: { instituteId: null, key } });
        role = role
          ? await tx.role.update({
              where: { id: role.id },
              data: { name: ROLE_NAMES[key], isSystem: true },
            })
          : await tx.role.create({ data: { key, name: ROLE_NAMES[key], isSystem: true } });

        const wanted = permissionsForRole(key).map((k) => permId.get(k) as string);
        await tx.rolePermission.deleteMany({
          where: { roleId: role.id, permissionId: { notIn: wanted } },
        });
        await tx.rolePermission.createMany({
          data: wanted.map((permissionId) => ({ roleId: role.id, permissionId })),
          skipDuplicates: true,
        });
      }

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
