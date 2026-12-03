import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { API_PREFIX, configureApp } from './bootstrap';
import type { Env } from './config/env';

async function main(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Cloudflare Tunnel (cloudflared) localhost se connect karta hai: sirf loopback proxy ka
  // X-Forwarded-For maano, taaki rate limit asli client IP par lage. LAN/public client spoof nahi kar sakte.
  app.set('trust proxy', 'loopback');
  configureApp(app);

  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const host = config.get('HOST', { infer: true });
  const port = config.get('PORT', { infer: true });
  await app.listen(port, host);

  const logger = new Logger('Bootstrap');
  logger.log(`Syntax World API: http://${host}:${port}/${API_PREFIX}/health`);
  if (config.get('SWAGGER_ENABLED', { infer: true })) {
    logger.log(`Swagger docs:     http://${host}:${port}/${API_PREFIX}/docs`);
  }
}

void main();
