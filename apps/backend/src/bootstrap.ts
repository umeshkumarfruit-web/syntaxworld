import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { IncomingMessage } from 'node:http';
import { clientIpMiddleware } from './common/client-ip';
import type { Env } from './config/env';

export const API_PREFIX = 'api/v1';

declare module 'express' {
  interface Request {
    /** Sirf payment webhooks ke liye: signature raw bytes par hi check hota hai */
    rawBody?: Buffer;
  }
}

const WEBHOOK_PATH = `/${API_PREFIX}/finance/webhooks/`;

/**
 * App ki common setting - main.ts aur e2e tests dono yahi use karte hain,
 * taaki test bilkul asli app jaisa behave kare.
 */
export function configureApp(app: NestExpressApplication): INestApplication {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix(API_PREFIX);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    clientIpMiddleware({
      proxySecret: config.get('PROXY_SHARED_SECRET', { infer: true }),
      vercel: !!process.env.VERCEL,
    }),
  );
  // `verify` express body-parser ka option hai (Nest ke type mein nahi). Raw bytes sirf webhook
  // routes ke liye rakhte hain, baaki requests par extra memory nahi.
  const jsonOptions = {
    limit: '1mb',
    verify: (req: IncomingMessage & { rawBody?: Buffer }, _res: unknown, buf: Buffer) => {
      if (req.url?.startsWith(WEBHOOK_PATH)) req.rawBody = buf;
    },
  };
  app.useBodyParser('json', jsonOptions as { limit: string });
  app.useBodyParser('urlencoded', { limit: '1mb', extended: false });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  const swaggerOn =
    config.get('SWAGGER_ENABLED', { infer: true }) &&
    config.get('NODE_ENV', { infer: true }) !== 'production';
  if (swaggerOn) {
    const doc = new DocumentBuilder()
      .setTitle('Syntax World ERP API')
      .setDescription('Syntax World ERP & LMS backend. Base path /api/v1.')
      .setVersion('1.0')
      .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'access-token')
      .build();
    SwaggerModule.setup(`${API_PREFIX}/docs`, app, () => SwaggerModule.createDocument(app, doc));
  }
  return app;
}
