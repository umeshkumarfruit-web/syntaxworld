import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { PrismaService } from '../src/database/prisma.service';

describe('Health (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const server = (): App => app.getHttpServer() as App;

  it('GET /api/v1/health -> 200 with database up', async () => {
    const res = await request(server()).get('/api/v1/health').expect(200);
    expect(res.body.data).toMatchObject({ status: 'ok', database: 'up' });
  });

  it('is connected to the *_test database only', async () => {
    const prisma = app.get(PrismaService);
    const rows = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    expect(rows[0].db).toBe('syntax_world_erp_test');
  });

  it('sets security headers (helmet) and hides x-powered-by', async () => {
    const res = await request(server()).get('/api/v1/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('unknown route -> 404 without stack trace', async () => {
    const res = await request(server()).get('/api/v1/does-not-exist').expect(404);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.(ts|js):\d+/);
  });

  it('route without /api/v1 prefix -> 404', async () => {
    await request(server()).get('/health').expect(404);
  });
});
