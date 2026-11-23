/**
 * E2E fixtures: har run ek NAYA institute (random slug) banata hai - kisi aur data ko nahi chhuta.
 * Sirf *_test database par chalta hai (test/setup-env.ts guard).
 */
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Type } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';
import { syncPermissionsAndRoles } from '../src/database/seed-core';
import { hashPassword } from '../src/auth/password';
import type { RoleKey } from '../src/access/permission-catalog';

export const TEST_PASSWORD = 'Test-pass-2026';

export async function createTestApp(
  extraControllers: Type[] = [],
  /** Provider override, jaise RazorpayClient ka fake (tests asli Razorpay ko kabhi call nahi karte) */
  overrides: { provide: Type; useValue: unknown }[] = [],
): Promise<NestExpressApplication> {
  let builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: extraControllers,
  });
  for (const o of overrides) builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

export interface World {
  instituteId: string;
  slug: string;
  branchA: string;
  branchB: string;
}

export async function createWorld(prisma: PrismaService, label = 'w'): Promise<World> {
  await prisma.$transaction((tx) => syncPermissionsAndRoles(tx));
  const tag = randomUUID().slice(0, 8);
  const slug = `test-${label}-${tag}`;
  const inst = await prisma.institute.create({ data: { slug, name: `Test ${label} ${tag}` } });
  await prisma.instituteSettings.create({ data: { instituteId: inst.id } });
  const a = await prisma.branch.create({
    data: { instituteId: inst.id, code: 'BRA', name: 'Branch A' },
  });
  const b = await prisma.branch.create({
    data: { instituteId: inst.id, code: 'BRB', name: 'Branch B' },
  });
  return { instituteId: inst.id, slug, branchA: a.id, branchB: b.id };
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
}

let passwordHashCache: string | undefined;

export async function createUser(
  prisma: PrismaService,
  world: World,
  role: RoleKey,
  branchId: string | null = null,
): Promise<TestUser> {
  passwordHashCache ??= await hashPassword(TEST_PASSWORD);
  const email = `${role}-${randomUUID().slice(0, 8)}@${world.slug}.test`;
  const r = await prisma.role.findFirstOrThrow({ where: { instituteId: null, key: role } });
  const u = await prisma.user.create({
    data: {
      instituteId: world.instituteId,
      email,
      passwordHash: passwordHashCache,
      status: 'active',
    },
  });
  await prisma.userRole.create({
    data: { instituteId: world.instituteId, userId: u.id, roleId: r.id, branchId },
  });
  return { id: u.id, email, password: TEST_PASSWORD };
}

export function http(app: NestExpressApplication) {
  return request(app.getHttpServer() as App);
}

export async function login(
  app: NestExpressApplication,
  world: World,
  user: TestUser,
): Promise<{ accessToken: string; refreshToken: string }> {
  const res = await http(app)
    .post('/api/v1/auth/login')
    .send({ instituteSlug: world.slug, identifier: user.email, password: user.password })
    .expect(200);
  return res.body.data as { accessToken: string; refreshToken: string };
}
