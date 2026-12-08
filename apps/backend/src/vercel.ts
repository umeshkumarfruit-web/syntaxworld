import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

/**
 * Vercel serverless entry. NestJS 12 sirf ESM hai aur Vercel ka runtime CJS se ESM `require()`
 * nahi karne deta, isliye `npm run vercel-build` is file ko esbuild se ek CJS bundle
 * (api/_server.cjs) mein badalta hai. App har cold start par ek hi baar banta hai.
 */
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

let server: Promise<Handler> | undefined;

async function create(): Promise<Handler> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Sirf ek hop (Vercel edge) par bharosa - client ka likha X-Forwarded-For nahi.
  // Asli IP common/client-ip.ts Vercel ke apne header se leta hai.
  app.set('trust proxy', 1);
  configureApp(app);
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  server ??= create();
  try {
    (await server)(req, res);
  } catch (err) {
    server = undefined;
    throw err;
  }
}
