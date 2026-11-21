import type { Prisma } from '../generated/prisma/client';
import {
  PERMISSIONS,
  ROLE_KEYS,
  ROLE_NAMES,
  permissionsForRole,
} from '../access/permission-catalog';

/**
 * Permissions + 4 system roles ko catalog ke saath EXACT sync karta hai (idempotent).
 * prisma/seed.ts aur tests dono yahi use karte hain.
 */
export async function syncPermissionsAndRoles(tx: Prisma.TransactionClient): Promise<void> {
  for (const p of PERMISSIONS) {
    await tx.permission.upsert({
      where: { key: p.key },
      create: { key: p.key, module: p.module, description: p.description },
      update: { module: p.module, description: p.description },
    });
  }
  const allPerms = await tx.permission.findMany({ select: { id: true, key: true } });
  const permId = new Map(allPerms.map((p) => [p.key, p.id]));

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

  // Catalog se hataye gaye system role (jaise receptionist): permissions hata do taaki koi access na bache.
  // Role / user records delete nahi hote.
  const retired = await tx.role.findMany({
    where: { instituteId: null, isSystem: true, key: { notIn: [...ROLE_KEYS] } },
    select: { id: true },
  });
  if (retired.length) {
    await tx.rolePermission.deleteMany({ where: { roleId: { in: retired.map((r) => r.id) } } });
  }
}
