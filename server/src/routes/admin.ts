import { Router } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, setSetting, tx, update, type DB, type Row } from '../db/index.js';
import { destroyUserSessions, hashPassword, requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { can, ROLES, type Module, type Role } from '../lib/permissions.js';
import { audit } from '../lib/records.js';
import { idParam, listRows, queryParam } from '../lib/resource.js';

const roleSchema = z.enum(Object.keys(ROLES) as [Role, ...Role[]]);

const userSchema = z.object({
  name: f.reqText(150),
  email: z.email('Enter a valid email').max(200),
  role: roleSchema,
  employee_id: f.id,
  password: z.string().min(8, 'Use at least 8 characters').max(200),
});

const userPatch = z.object({
  name: f.optText(150),
  role: roleSchema.optional(),
  employee_id: f.id,
  active: f.bool,
  password: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8, 'Use at least 8 characters').max(200).optional()),
});

const USER_SELECT = `SELECT t.id, t.name, t.email, t.role, t.employee_id, t.active, t.last_login_at, t.created_at,
  e.emp_code, e.name AS employee_name FROM users t LEFT JOIN employees e ON e.id = t.employee_id`;

const companySchema = z.object({
  name: f.reqText(150),
  tagline: f.optText(150),
  address: f.text(300),
  state: f.reqOneOf(C.INDIAN_STATES),
  gstin: f.gstin,
  email: f.email,
  phone: f.phone,
  website: f.text(150),
  bankDetails: f.text(600),
  quoteTerms: f.text(2000),
  docPrefix: z.string().trim().regex(/^[A-Z0-9]{1,6}$/, 'Use 1–6 capital letters or digits'),
});

const policySchema = z.object({
  maxDiscountPercent: f.reqNum(0, 100),
  incentiveThresholdPercent: f.reqNum(0, 500),
  weldWarrantyMonths: f.reqNum(1, 120),
  weeklyOffDays: z.array(z.number().int().min(0).max(6)).max(6),
});

/** Which module a record's history belongs to, for access checks. */
const HISTORY_MODULE: Record<string, Module> = {
  account: 'accounts', contact: 'contacts', lead: 'leads', opportunity: 'opportunities', tender: 'tenders',
  quotation: 'quotations', order: 'orders', ticket: 'tickets', amc: 'amc', weld: 'welds', batch: 'batches',
  product: 'products', employee: 'employees',
};

export function adminRoutes(db: DB) {
  const router = Router();

  router.get('/users', requirePerm('users', 'r'), (req, res) => {
    res.json(
      listRows(
        { db, req, user: req.user! },
        { select: USER_SELECT, search: ['t.name', 't.email'], filters: { role: 't.role', active: 't.active' }, sorts: { name: 't.name' }, defaultSort: 't.active DESC, t.name' },
      ),
    );
  });

  router.post('/users', requirePerm('users', 'c'), (req, res) => {
    if (req.user!.role !== 'admin') throw forbidden('Only an administrator can create logins');
    const input = userSchema.parse(req.body ?? {});
    if (get(db, 'SELECT 1 FROM users WHERE email = ?', input.email)) throw conflict('A login with this email already exists');
    const { password, ...rest } = input;
    const id = tx(db, () => {
      const id = insert(db, 'users', { ...rest, password_hash: hashPassword(password) });
      audit(db, req.user, 'create', 'user', id, `${input.email} (${ROLES[input.role]})`);
      return id;
    });
    res.status(201).json(get(db, `${USER_SELECT} WHERE t.id = ?`, id));
  });

  router.patch('/users/:id', requirePerm('users', 'u'), (req, res) => {
    if (req.user!.role !== 'admin') throw forbidden('Only an administrator can change logins');
    const id = idParam(req);
    const existing = get(db, `${USER_SELECT} WHERE t.id = ?`, id);
    if (!existing) throw notFound('User');
    const input = userPatch.parse(req.body ?? {});
    const deactivating = input.active === false && existing.active;
    const demoting = input.role && input.role !== 'admin' && existing.role === 'admin';
    if (id === req.user!.id && (deactivating || demoting)) throw badRequest("You can't remove your own admin access");
    const { password, ...rest } = input;
    const patch: Row = { ...rest };
    if (password) patch.password_hash = hashPassword(password);
    tx(db, () => {
      update(db, 'users', id, patch);
      if (deactivating || password || (input.role && input.role !== existing.role)) destroyUserSessions(db, id);
      audit(db, req.user, 'update', 'user', id, `${existing.email}: ${Object.keys(input).join(', ')}`);
    });
    res.json(get(db, `${USER_SELECT} WHERE t.id = ?`, id));
  });

  router.get('/settings', (req, res) => {
    const company = getSetting(db, 'company', C.DEFAULT_COMPANY);
    const policy = getSetting(db, 'policy', C.DEFAULT_POLICY);
    res.json({ company: can(req.user!.role, 'settings', 'r') ? company : { name: company.name, state: company.state }, policy });
  });

  router.put('/settings/company', requirePerm('settings', 'u'), (req, res) => {
    const input = companySchema.parse(req.body ?? {});
    const company = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? '']));
    setSetting(db, 'company', company);
    audit(db, req.user, 'update', 'settings', null, 'Company profile');
    res.json(getSetting(db, 'company', C.DEFAULT_COMPANY));
  });

  router.put('/settings/policy', requirePerm('settings', 'u'), (req, res) => {
    setSetting(db, 'policy', policySchema.parse(req.body ?? {}));
    audit(db, req.user, 'update', 'settings', null, 'Business rules');
    res.json(getSetting(db, 'policy', C.DEFAULT_POLICY));
  });

  router.get('/audit', (req, res) => {
    const entity = queryParam(req, 'entity');
    const entityId = Number(queryParam(req, 'entity_id'));
    if (entity && entityId) {
      const module = HISTORY_MODULE[entity];
      if (!module || !can(req.user!.role, module, 'r')) throw forbidden();
      res.json({ items: all(db, 'SELECT * FROM audit_log WHERE entity = ? AND entity_id = ? ORDER BY id DESC LIMIT 50', entity, entityId) });
      return;
    }
    if (!can(req.user!.role, 'settings', 'r')) throw forbidden();
    res.json(
      listRows(
        { db, req, user: req.user! },
        { select: 'SELECT t.* FROM audit_log t', search: ['t.user_name', 't.summary', 't.entity'], filters: { entity: 't.entity', action: 't.action' }, sorts: {}, defaultSort: 't.created_at DESC' },
      ),
    );
  });

  router.delete('/sessions', (req, res) => {
    // "Sign out everywhere" for the current user.
    run(db, 'DELETE FROM sessions WHERE user_id = ?', req.user!.id);
    res.status(204).end();
  });

  return router;
}
