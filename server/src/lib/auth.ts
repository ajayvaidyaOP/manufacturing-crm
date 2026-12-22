import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { get, run, type DB } from '../db/index.js';
import { forbidden, unauthorized } from './errors.js';
import { can, type Action, type Module, type Role } from './permissions.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  employeeId: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: DB, userId: number, hours: number): string {
  const token = randomBytes(32).toString('base64url');
  run(db, 'DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
  run(
    db,
    'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    sha256(token),
    userId,
    new Date(Date.now() + hours * 3_600_000).toISOString(),
  );
  return token;
}

export const destroySession = (db: DB, token: string) => run(db, 'DELETE FROM sessions WHERE token_hash = ?', sha256(token));
export const destroyUserSessions = (db: DB, userId: number) => run(db, 'DELETE FROM sessions WHERE user_id = ?', userId);

export function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7) : null;
}

export function authenticate(db: DB): RequestHandler {
  return (req, _res, next) => {
    const token = bearerToken(req);
    if (!token) return next(unauthorized());
    const row = get<{ id: number; name: string; email: string; role: Role; employee_id: number | null }>(
      db,
      `SELECT u.id, u.name, u.email, u.role, u.employee_id FROM sessions s
       JOIN users u ON u.id = s.user_id AND u.active = 1
       WHERE s.token_hash = ? AND s.expires_at > ?`,
      sha256(token),
      new Date().toISOString(),
    );
    if (!row) return next(unauthorized('Your session has expired. Please sign in again.'));
    req.user = { id: row.id, name: row.name, email: row.email, role: row.role, employeeId: row.employee_id };
    next();
  };
}

export function requirePerm(module: Module, action: Action): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!can(req.user.role, module, action)) return next(forbidden());
    next();
  };
}

/** Small fixed-window limiter; enough for a single-process deployment. */
export function rateLimit(max: number, windowMs: number, keyOf: (req: Request) => string): RequestHandler {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req, res, next) => {
    const now = Date.now();
    const key = keyOf(req);
    let entry = hits.get(key);
    if (!entry || entry.reset < now) {
      if (hits.size > 5_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    if (++entry.count > max) {
      res.status(429).json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
      return;
    }
    next();
  };
}
