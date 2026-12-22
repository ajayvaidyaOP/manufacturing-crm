import { randomBytes } from 'node:crypto';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { get, insert, openDb } from './db/index.js';
import { seedDemo } from './db/seed.js';
import { hashPassword } from './lib/auth.js';
import { setTimeZone } from './lib/time.js';

const config = loadConfig();
setTimeZone(config.timeZone);
const db = openDb(config.dbFile);

// First run: demo data in demo mode, otherwise a single administrator.
if (!get(db, 'SELECT 1 FROM users LIMIT 1')) {
  if (config.demoMode) {
    seedDemo(db);
    console.log('Loaded demo data (DEMO_MODE=true).');
  } else {
    const password = config.adminPassword ?? randomBytes(12).toString('base64url');
    insert(db, 'users', { name: 'Administrator', email: config.adminEmail, role: 'admin', password_hash: hashPassword(password) });
    console.log(`Created administrator ${config.adminEmail}`);
    if (!config.adminPassword) console.log(`One-time password (change it after signing in): ${password}`);
  }
}

const server = createApp(db, config).listen(config.port, config.host, () => {
  console.log(`Chakradhar CRM running on http://${config.host}:${config.port}`);
});

const shutdown = () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5_000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
