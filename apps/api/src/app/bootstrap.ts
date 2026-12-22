import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import { AUTH, type Auth } from '../auth/auth';
import { APP_CONFIG, type AppConfig } from '../config';

export const API_PREFIX = 'api/v1';

/**
 * Shared HTTP setup for main.ts and the e2e tests. Better Auth must see the
 * raw request body, so Nest is created with `bodyParser: false`, the auth
 * handler is mounted first and JSON parsing is added after it.
 */
export function configureApp(app: NestExpressApplication): INestApplication {
  const auth = app.get<Auth>(AUTH);
  const config = app.get<AppConfig>(APP_CONFIG);
  const express = app.getHttpAdapter().getInstance();
  express.disable('x-powered-by');
  express.all('/api/auth/{*any}', toNodeHandler(auth));
  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix(API_PREFIX);
  app.enableCors({
    origin: config.WEB_ORIGINS.split(',').map((o) => o.trim()),
    credentials: true,
    // Content-Disposition: the web saves downloads under the API's file name.
    exposedHeaders: ['set-auth-token', 'Content-Disposition'],
  });
  app.enableShutdownHooks();
  return app;
}
