import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from 'nestjs-pino';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import * as fs from 'fs';
import { join } from 'path';
import type { NextFunction, Request, Response } from 'express';
import { buildAppModule } from './app.module';
import { ENV, Env, loadDotEnv, loadEnv } from './config/env';
import { globalValidationPipe } from './common/validation.pipe';
import { WsHub } from './live/ws.hub';
import { landingPage, privacyPage } from './seo';

export async function createApp(env: Env = loadEnv()) {
  const app = await NestFactory.create<NestExpressApplication>(buildAppModule(env), { bufferLogs: true, bodyParser: false });
  app.useLogger(app.get(Logger));
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'", 'https://maps.googleapis.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https://maps.googleapis.com'],
          mediaSrc: ["'self'", 'blob:'],
          workerSrc: ["'self'", 'blob:'],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      // OpenStreetMap refuses tile requests that carry no Referer (helmet's default is no-referrer).
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb', inflate: true });
  app.useBodyParser('urlencoded', { limit: '64kb', extended: false });
  const origins = env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins, credentials: true, maxAge: 600 });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(globalValidationPipe());
  app.enableShutdownHooks();

  const publicDir = [join(__dirname, '..', 'public'), join(process.cwd(), 'apps', 'api', 'public'), join(process.cwd(), 'public')].find((p) => fs.existsSync(p));
  if (publicDir) {
    const spa = join(publicDir, 'app', 'index.html');
    // The landing page shares the dashboard's HTML file; only its title and description differ.
    let landing = '';
    const landingHtml = () => (landing ||= landingPage(fs.readFileSync(spa, 'utf8')));
    let privacy = '';
    const privacyHtml = () => (privacy ||= privacyPage(fs.readFileSync(spa, 'utf8')));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path === '/diag.html' && !env.TEST_KEY) return res.status(404).send('Not found');
      // Only the landing page belongs in search results; the dashboard and test pages do not.
      if (req.path === '/app' || (req.path.startsWith('/app/') && !req.path.startsWith('/app/assets/')) || /^\/(admin|employee|diag)\.html$/.test(req.path)) res.setHeader('X-Robots-Tag', 'noindex');
      // "/" shows the public landing page; its Login button leads to the dashboard at /app/.
      if ((req.method === 'GET' || req.method === 'HEAD') && (req.path === '/' || req.path === '/index.html') && fs.existsSync(spa)) return res.type('html').send(landingHtml());
      if ((req.method === 'GET' || req.method === 'HEAD') && req.path === '/privacy' && fs.existsSync(spa)) return res.type('html').send(privacyHtml());
      if ((req.method === 'GET' || req.method === 'HEAD') && ['/terms', '/about', '/contact'].includes(req.path) && fs.existsSync(spa)) return res.sendFile(spa);
      next();
    });
    app.useStaticAssets(publicDir, { index: 'index.html', maxAge: env.NODE_ENV === 'production' ? '1h' : 0 });
    app.use((req: Request, res: Response, next: NextFunction) => (req.method === 'GET' && (req.path === '/app' || req.path.startsWith('/app/')) && fs.existsSync(spa) ? res.sendFile(spa) : next()));
  }
  if (env.NODE_ENV !== 'production' || env.ENABLE_DOCS) {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('PMC SMART TRACK API').setVersion('1.0').addBearerAuth().build());
    SwaggerModule.setup('docs', app, doc);
  }
  return app;
}

async function bootstrap() {
  loadDotEnv();
  const env = loadEnv();
  const app = await createApp(env);
  app.get(WsHub).attach(app.getHttpServer());
  await app.listen(env.PORT, '0.0.0.0');
  app.get(Logger).log(`PMC SMART TRACK API listening on ${env.PORT} (Node ${process.version}, ${env.NODE_ENV})`, 'Boot');
}

if (require.main === module) {
  bootstrap().catch((e: Error) => {
    console.error('Startup failed:', e.message);
    process.exit(1);
  });
}

export { ENV };
