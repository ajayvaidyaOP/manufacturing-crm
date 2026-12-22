// Starts the Java backend (Gradle, backend/) and the React/Vite frontend (frontend/) together: `npm run dev`.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';
const gradle = isWin ? 'gradlew.bat' : './gradlew';
const port = process.env.PORT ?? '4000';
const webPort = process.env.WEB_PORT ?? '5173';

const children = [];
function start(label, command, args, cwd, env) {
  const child = spawn(command, args, {
    cwd,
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

// DEMO_MODE defaults to on for local development so a fresh database is seeded
// with sample data and one-click demo logins. Set DEMO_MODE=false for a clean run.
start('api', gradle, ['run', '--console=plain'], path.join(root, 'backend'), {
  PORT: port,
  DEMO_MODE: process.env.DEMO_MODE ?? 'true',
});
start('frontend', npm, ['run', 'dev', '-w', 'frontend'], root, {
  WEB_PORT: webPort,
  API_URL: process.env.API_URL ?? `http://127.0.0.1:${port}`,
});

console.log(`API  http://127.0.0.1:${port}`);
console.log(`Frontend http://127.0.0.1:${webPort}  (proxies /api to the backend)`);
