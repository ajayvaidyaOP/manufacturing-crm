// Starts the API (tsx watch) and the Vite web app together: `npm run dev`.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const port = process.env.PORT ?? '4000';
const webPort = process.env.WEB_PORT ?? '5173';

const children = [];
function start(label, command, args, env) {
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const prefix = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(`[${label}] ${line}\n`);
    });
  };
  prefix(child.stdout, process.stdout);
  prefix(child.stderr, process.stderr);
  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[${label}] exited with code ${code}`);
      shutdown(code);
    }
  });
  children.push(child);
  return child;
}

function shutdown(code = 0) {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 300).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

// DEMO_MODE defaults to on for local development so a fresh DB is seeded with sample
// data and one-click demo logins. Set DEMO_MODE=false in .env for a clean production-like run.
start('api', npm, ['run', 'dev', '-w', 'server'], {
  PORT: port,
  DEMO_MODE: process.env.DEMO_MODE ?? 'true',
});
start('web', npm, ['run', 'dev', '-w', 'web'], {
  WEB_PORT: webPort,
  API_URL: process.env.API_URL ?? `http://127.0.0.1:${port}`,
});

console.log(`API  http://127.0.0.1:${port}`);
console.log(`Web  http://127.0.0.1:${webPort}  (proxies /api to the API)`);
