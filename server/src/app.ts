import fs from 'node:fs';
import path from 'node:path';
import compression from 'compression';
import express from 'express';
import helmet from 'helmet';
import type { Config } from './config.js';
import type { DB } from './db/index.js';
import { authenticate } from './lib/auth.js';
import { errorHandler, notFound } from './lib/errors.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { crmRoutes } from './routes/crm.js';
import { hrRoutes } from './routes/hr.js';
import { insightRoutes } from './routes/insights.js';
import { integrationRoutes } from './routes/integrations.js';
import { metaRoutes } from './routes/meta.js';
import { opsRoutes } from './routes/ops.js';
import { publicRoutes } from './routes/public.js';
import { salesRoutes } from './routes/sales.js';

export function createApp(db: DB, config: Config) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          fontSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
          frameAncestors: config.frameAncestors.split(/\s+/).filter(Boolean),
        },
      },
      // Framing is governed by CSP frame-ancestors (so the company website can embed the enquiry form).
      xFrameOptions: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    }),
  );
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/public', publicRoutes(db, config));
  app.use('/api/auth', authRoutes(db, config));
  app.use('/api/integrations', integrationRoutes(db, config));

  const api = express.Router();
  api.use(authenticate(db));
  api.use(metaRoutes(db));
  api.use(crmRoutes(db));
  api.use(salesRoutes(db, config.assetsDir));
  api.use(opsRoutes(db));
  api.use(hrRoutes(db));
  api.use(insightRoutes(db));
  api.use(adminRoutes(db));
  api.use((_req, _res, next) => next(notFound('Endpoint')));
  app.use('/api', api);

  // Built web app (production). In development Vite serves it and proxies /api here.
  const index = path.join(config.webDist, 'index.html');
  if (fs.existsSync(index)) {
    app.use(
      '/assets',
      express.static(path.join(config.webDist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }),
    );
    app.use(express.static(config.webDist, { index: false, maxAge: '1h' }));
    app.get('/{*path}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(index);
    });
  }

  app.use(errorHandler);
  return app;
}
