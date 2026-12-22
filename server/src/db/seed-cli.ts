// `npm run seed` — load demo data. Refuses to touch a database that already has users
// unless run with --reset, which deletes the database file first.
import fs from 'node:fs';
import { loadConfig } from '../config.js';
import { setTimeZone } from '../lib/time.js';
import { get, openDb } from './index.js';
import { DEMO_PASSWORD, seedDemo } from './seed.js';

const config = loadConfig();
setTimeZone(config.timeZone);

if (process.argv.includes('--reset')) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(config.dbFile + suffix, { force: true });
}
const db = openDb(config.dbFile);
if (get(db, 'SELECT 1 FROM users LIMIT 1')) {
  console.error('Database already has data. Use `npm run seed -- --reset` to wipe it and load demo data.');
  process.exit(1);
}
seedDemo(db);
db.close();
console.log(`Demo data loaded into ${config.dbFile}. Sign in with admin@cdi.demo / ${DEMO_PASSWORD}`);
