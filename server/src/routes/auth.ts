import { Router } from 'express';
import { z } from 'zod';
import { get, run, type DB } from '../db/index.js';
import type { Config } from '../config.js';
import { authenticate, bearerToken, createSession, destroySession, destroyUserSessions, hashPassword, rateLimit, verifyPassword } from '../lib/auth.js';
import { badRequest, unauthorized } from '../lib/errors.js';
import { permissionsFor, ROLES, type Role } from '../lib/permissions.js';
import { audit } from '../lib/records.js';

// Compared against when the email is unknown, so response time doesn't reveal which emails exist.
const DUMMY_HASH = hashPassword('not-a-real-password');

export function profile(db: DB, userId: number) {
  const u = get<{ id: number; name: string; email: string; role: Role; employee_id: number | null; designation: string | null; emp_code: string | null }>(
    db,
    `SELECT u.id, u.name, u.email, u.role, u.employee_id, e.designation, e.emp_code
     FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`,
    userId,
  )!;
  return {
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      roleName: ROLES[u.role],
      employeeId: u.employee_id,
      designation: u.designation,
      empCode: u.emp_code,
    },
    permissions: permissionsFor(u.role),
  };
}

export function authRoutes(db: DB, config: Config) {
  const router = Router();
  const limiter = rateLimit(10, 15 * 60_000, (req) => `${req.ip}:${String(req.body?.email ?? '').toLowerCase()}`);

  router.post('/login', limiter, (req, res) => {
    const { email, password } = z
      .object({ email: z.string().trim().min(3, 'Enter your email'), password: z.string().min(1, 'Enter your password') })
      .parse(req.body ?? {});
    const user = get<{ id: number; password_hash: string; name: string; role: Role; employee_id: number | null }>(
      db,
      'SELECT * FROM users WHERE email = ? AND active = 1',
      email,
    );
    const valid = verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !valid) throw unauthorized('Wrong email or password');
    const token = createSession(db, user.id, config.sessionHours);
    run(db, 'UPDATE users SET last_login_at = ? WHERE id = ?', new Date().toISOString(), user.id);
    res.json({ token, ...profile(db, user.id) });
  });

  router.post('/logout', authenticate(db), (req, res) => {
    destroySession(db, bearerToken(req)!);
    res.status(204).end();
  });

  router.get('/me', authenticate(db), (req, res) => res.json(profile(db, req.user!.id)));

  router.post('/password', authenticate(db), (req, res) => {
    const input = z
      .object({ current: z.string().min(1), next: z.string().min(8, 'Use at least 8 characters').max(200) })
      .parse(req.body ?? {});
    const row = get<{ password_hash: string }>(db, 'SELECT password_hash FROM users WHERE id = ?', req.user!.id)!;
    if (!verifyPassword(input.current, row.password_hash)) throw badRequest('Current password is wrong', { current: 'Wrong password' });
    run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(input.next), req.user!.id);
    destroyUserSessions(db, req.user!.id);
    audit(db, req.user, 'update', 'user', req.user!.id, 'Changed own password');
    res.json({ token: createSession(db, req.user!.id, config.sessionHours) });
  });

  return router;
}
