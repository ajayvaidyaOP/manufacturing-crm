import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Works both from src/ (tsx) and dist/ (compiled).
const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    port: Number(env.PORT ?? 4000),
    host: env.HOST ?? '0.0.0.0',
    dbFile: env.DB_FILE ?? path.join(REPO_ROOT, 'data', 'crm.db'),
    /** Seeds sample data and shows one-click demo logins. Never enable in production. */
    demoMode: env.DEMO_MODE === 'true',
    adminEmail: env.ADMIN_EMAIL ?? 'admin@chakradhar.local',
    adminPassword: env.ADMIN_PASSWORD,
    /** Shared secret for external HR / payroll systems. Integration API is off when empty. */
    integrationApiKey: env.INTEGRATION_API_KEY ?? '',
    timeZone: env.APP_TIMEZONE ?? 'Asia/Kolkata',
    sessionHours: Number(env.SESSION_HOURS ?? 12),
    /** Who may embed the app (and the website enquiry form) in an iframe. */
    frameAncestors:
      env.FRAME_ANCESTORS ?? "'self' https://chakradharindustries.com https://www.chakradharindustries.com",
    webDist: env.WEB_DIST ?? path.join(REPO_ROOT, 'web', 'dist'),
    assetsDir: path.join(SERVER_ROOT, 'assets'),
  };
}

export type Config = ReturnType<typeof loadConfig>;
