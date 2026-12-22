// Machine-to-machine API so an external HR / payroll system (greytHR, Keka, Zoho People,
// an in-house tool…) can stay in step with the CRM. Disabled unless INTEGRATION_API_KEY is set.
import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { destroyUserSessions } from '../lib/auth.js';
import type { Config } from '../config.js';
import * as C from '../lib/constants.js';
import { notFound, unauthorized } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { salesPerformance } from '../lib/performance.js';
import { audit } from '../lib/records.js';
import { queryParam } from '../lib/resource.js';
import { financialYear, today, workingDays } from '../lib/time.js';

const digest = (s: string) => createHash('sha256').update(s).digest();

const employeeSync = z.array(
  z.object({
    emp_code: f.reqText(20),
    name: f.reqText(150),
    department: f.reqOneOf(C.DEPARTMENTS),
    designation: f.text(150),
    email: f.email,
    phone: f.phone,
    location: f.text(150),
    date_of_joining: f.date,
    status: f.optOneOf(C.EMPLOYEE_STATUSES),
    external_ref: f.text(100),
    manager_emp_code: f.text(20),
  }),
).max(2000);

const leaveSync = z.array(
  z.object({ emp_code: f.reqText(20), type: f.reqOneOf(C.LEAVE_TYPES), from_date: f.reqDate, to_date: f.reqDate }),
).max(2000);

export function integrationRoutes(db: DB, config: Config) {
  const router = Router();

  router.use((req, _res, next) => {
    if (!config.integrationApiKey) return next(notFound('Integration API'));
    const key = String(req.headers['x-api-key'] ?? '');
    if (!timingSafeEqual(digest(key), digest(config.integrationApiKey))) return next(unauthorized('Invalid API key'));
    next();
  });

  router.get('/hr/employees', (_req, res) => {
    res.json(
      all(
        db,
        `SELECT e.emp_code, e.name, e.department, e.designation, e.email, e.phone, e.location, e.date_of_joining,
           e.status, e.external_ref, m.emp_code AS manager_emp_code
         FROM employees e LEFT JOIN employees m ON m.id = e.manager_id ORDER BY e.emp_code`,
      ),
    );
  });

  router.put('/hr/employees', (req, res) => {
    const rows = employeeSync.parse(req.body);
    const result = { created: 0, updated: 0, loginsDisabled: 0 };
    tx(db, () => {
      for (const { manager_emp_code: _m, ...row } of rows) {
        const existing = get(db, 'SELECT id, status FROM employees WHERE emp_code = ?', row.emp_code);
        const data = Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as Row;
        if (existing) {
          update(db, 'employees', existing.id, data);
          result.updated++;
          if (data.status === 'inactive' && existing.status !== 'inactive') {
            const user = get<{ id: number }>(db, 'SELECT id FROM users WHERE employee_id = ? AND active = 1', existing.id);
            if (user) {
              run(db, 'UPDATE users SET active = 0 WHERE id = ?', user.id);
              destroyUserSessions(db, user.id);
              result.loginsDisabled++;
            }
          }
        } else {
          insert(db, 'employees', data);
          result.created++;
        }
      }
      // Managers in a second pass so order within the payload doesn't matter.
      for (const row of rows) {
        if (!row.manager_emp_code) continue;
        run(db, 'UPDATE employees SET manager_id = (SELECT id FROM employees WHERE emp_code = ?) WHERE emp_code = ?', row.manager_emp_code, row.emp_code);
      }
      audit(db, null, 'sync', 'employee', null, `HR sync: ${result.created} new, ${result.updated} updated`);
    });
    res.json(result);
  });

  router.post('/hr/leaves', (req, res) => {
    const rows = leaveSync.parse(req.body);
    const offDays = getSetting(db, 'policy', C.DEFAULT_POLICY).weeklyOffDays;
    const result = { created: 0, skipped: [] as string[] };
    tx(db, () => {
      for (const row of rows) {
        const emp = get<{ id: number }>(db, 'SELECT id FROM employees WHERE emp_code = ?', row.emp_code);
        if (!emp || row.to_date < row.from_date) {
          result.skipped.push(`${row.emp_code} ${row.from_date}`);
          continue;
        }
        const exists = get(db, `SELECT 1 FROM leaves WHERE employee_id = ? AND from_date = ? AND to_date = ? AND status = 'approved'`, emp.id, row.from_date, row.to_date);
        if (exists) continue;
        insert(db, 'leaves', {
          employee_id: emp.id,
          type: row.type,
          from_date: row.from_date,
          to_date: row.to_date,
          days: workingDays(row.from_date, row.to_date, offDays),
          reason: 'Synced from HR system',
          status: 'approved',
          decided_at: new Date().toISOString(),
        });
        result.created++;
      }
      audit(db, null, 'sync', 'leave', null, `HR sync: ${result.created} approved leaves`);
    });
    res.json(result);
  });

  router.get('/hr/payroll', (req, res) => {
    const fy = queryParam(req, 'fy') ?? financialYear(today());
    res.json({
      fy,
      items: salesPerformance(db, fy).map((r) => ({
        emp_code: r.emp_code,
        name: r.name,
        achieved: r.achieved,
        percent: r.percent,
        incentive: r.incentive,
      })),
      expenses: all(
        db,
        `SELECT e.emp_code, c.claim_no, c.spent_on, c.category, c.amount FROM expenses c
         JOIN employees e ON e.id = c.employee_id WHERE c.status = 'approved' ORDER BY e.emp_code, c.spent_on`,
      ),
    });
  });

  return router;
}
