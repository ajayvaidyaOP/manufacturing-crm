import { Router } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { assignmentIssues, fieldCandidates, validCert } from '../lib/hr.js';
import { OWNER_RESTRICTED } from '../lib/permissions.js';
import { audit, docNumber } from '../lib/records.js';
import { idParam, queryParam, resourceRouter } from '../lib/resource.js';
import { addDays, addMonths, daysBetween, financialYear, today } from '../lib/time.js';

/** Stock that may actually be shipped: QC + inspection cleared, unexpired lots (or plain stock). */
export const availableStockSql = (alias = 't') => `
  CASE WHEN ${alias}.is_service THEN NULL WHEN ${alias}.batch_tracked THEN
    (SELECT COALESCE(SUM(b.qty_available), 0) FROM batches b WHERE b.product_id = ${alias}.id
      AND b.qc_status = 'passed' AND b.inspection_status = 'passed'
      AND (b.expiry_date IS NULL OR b.expiry_date >= '${today()}'))
  ELSE ${alias}.stock_qty END`;

const productSchema = z.object({
  sku: f.reqText(50),
  name: f.reqText(200),
  category: f.reqOneOf(C.PRODUCT_CATEGORIES),
  description: f.text(3000),
  unit: f.optText(20),
  hsn_code: f.text(20),
  gst_rate: f.optNum(0, 100),
  price: f.optNum(0),
  stock_qty: f.optNum(0),
  reorder_level: f.optNum(0),
  batch_tracked: f.bool,
  is_service: f.bool,
  shelf_life_months: f.num(1, 120),
  spec_ref: f.text(100),
  rdso_approved: f.bool,
  image: f.text(300),
  active: f.bool,
});

const batchCreateSchema = z.object({
  product_id: f.reqId,
  mfg_date: f.reqDate,
  rail_section: f.oneOf(C.RAIL_SECTIONS),
  rail_grade: f.oneOf(C.RAIL_GRADES),
  qty_produced: f.reqNum(1),
  remarks: f.text(1000),
});

const batchUpdateSchema = z.object({
  rail_section: f.oneOf(C.RAIL_SECTIONS),
  rail_grade: f.oneOf(C.RAIL_GRADES),
  hardness: f.num(0, 1000),
  transverse_load: f.num(0, 100000),
  deflection: f.num(0, 1000),
  spectro_ok: f.bool,
  macro_ok: f.bool,
  qc_status: f.optOneOf(['pending', 'passed', 'failed']),
  inspection_status: f.optOneOf(['pending', 'passed', 'rejected']),
  inspection_cert_no: f.text(100),
  inspected_on: f.date,
  remarks: f.text(1000),
});

const ticketSchema = z.object({
  account_id: f.reqId,
  contract_id: f.id,
  product_id: f.id,
  type: f.reqOneOf(C.TICKET_TYPES),
  title: f.reqText(300),
  description: f.text(3000),
  site_location: f.text(300),
  priority: f.optOneOf(C.TICKET_PRIORITIES),
  status: f.optOneOf(C.TICKET_STATUSES),
  assigned_to: f.id,
  scheduled_date: f.date,
  required_cert: f.oneOf(C.CERT_TYPES),
  resolution: f.text(3000),
});

const TICKET_SELECT = `
  SELECT t.*, a.name AS account_name, e.name AS assignee_name, p.name AS product_name, m.contract_no
  FROM tickets t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN employees e ON e.id = t.assigned_to
  LEFT JOIN products p ON p.id = t.product_id
  LEFT JOIN amc_contracts m ON m.id = t.contract_id`;

const amcSchema = z.object({
  account_id: f.reqId,
  product_id: f.id,
  title: f.reqText(300),
  units: f.optNum(1, 100000),
  site: f.text(300),
  start_date: f.reqDate,
  end_date: f.reqDate,
  value: f.optNum(0),
  visit_frequency_days: f.optNum(7, 366),
  next_visit_date: f.date,
  cancelled: f.bool,
  owner_id: f.id,
  notes: f.text(3000),
});

const decorateAmc = (row: Row) => {
  const date = today();
  const daysToExpiry = daysBetween(date, row.end_date);
  const state = row.cancelled ? 'cancelled' : daysToExpiry < 0 ? 'expired' : daysToExpiry <= 60 ? 'expiring' : 'active';
  return {
    ...row,
    state,
    days_to_expiry: daysToExpiry,
    visit_in_days: row.next_visit_date ? daysBetween(date, row.next_visit_date) : null,
  };
};

const LINES = ['UP', 'DN', 'Single', 'Yard', 'Loop'] as const;

const weldCreateSchema = z.object({
  account_id: f.reqId,
  order_id: f.id,
  project: f.text(300),
  section: f.text(200),
  km_post: f.text(50),
  line: f.oneOf(LINES),
  rail_section: f.reqOneOf(C.RAIL_SECTIONS),
  rail_grade: f.oneOf(C.RAIL_GRADES),
  weld_type: f.oneOf(C.WELD_TYPES),
  batch_id: f.id,
  welder_id: f.reqId,
  supervisor_id: f.id,
  welded_on: f.reqDate,
  remarks: f.text(1000),
});

const weldUpdateSchema = z.object({
  project: f.text(300),
  section: f.text(200),
  km_post: f.text(50),
  line: f.oneOf(LINES),
  usfd_status: f.optOneOf(C.USFD_STATUSES),
  usfd_tested_on: f.date,
  usfd_by: f.id,
  joint_status: f.optOneOf(C.JOINT_STATUSES),
  remarks: f.text(1000),
});

const WELD_SELECT = `
  SELECT t.*, a.name AS account_name, w.name AS welder_name, s.name AS supervisor_name,
    u.name AS tester_name, b.batch_no
  FROM welds t
  JOIN accounts a ON a.id = t.account_id
  JOIN employees w ON w.id = t.welder_id
  LEFT JOIN employees s ON s.id = t.supervisor_id
  LEFT JOIN employees u ON u.id = t.usfd_by
  LEFT JOIN batches b ON b.id = t.batch_id`;

const WELDER_CERT = 'AT Welder (IRS T-19)';
const TESTER_CERT = 'USFD Level-II';

export function opsRoutes(db: DB) {
  const router = Router();

  /* products */
  router.use(
    '/products',
    resourceRouter(db, {
      module: 'products',
      table: 'products',
      entity: 'product',
      create: productSchema,
      get select() {
        return `SELECT t.*, ${availableStockSql()} AS available,
          (SELECT COALESCE(SUM(b.qty_available), 0) FROM batches b WHERE b.product_id = t.id
            AND b.qc_status != 'failed' AND b.inspection_status = 'pending') AS in_qc
          FROM products t`;
      },
      search: ['t.name', 't.sku', 't.hsn_code'],
      filters: {
        category: 't.category',
        active: 't.active',
        batch_tracked: 't.batch_tracked',
        low: () => [`t.active = 1 AND t.reorder_level > 0 AND ${availableStockSql()} <= t.reorder_level`, []],
      },
      sorts: { name: 't.name', category: 't.category', price: 't.price', stock: 'available' },
      defaultSort: 't.category, t.name',
      title: (r) => `${r.sku} ${r.name}`,
    }),
  );

  /* production lots & QC */
  router.use(
    '/batches',
    resourceRouter(db, {
      module: 'batches',
      table: 'batches',
      entity: 'batch',
      create: batchCreateSchema,
      update: batchUpdateSchema,
      select: `SELECT t.*, p.name AS product_name, p.sku FROM batches t JOIN products p ON p.id = t.product_id`,
      search: ['t.batch_no', 'p.name', 't.inspection_cert_no'],
      filters: {
        product_id: 't.product_id',
        qc_status: 't.qc_status',
        inspection_status: 't.inspection_status',
        usable: () => [`t.qc_status = 'passed' AND t.qty_available > 0 AND (t.expiry_date IS NULL OR t.expiry_date >= ?)`, [today()]],
      },
      sorts: { date: 't.mfg_date', expiry: 't.expiry_date', batch: 't.batch_no' },
      defaultSort: 't.mfg_date DESC',
      title: (r) => `Lot ${r.batch_no}`,
      decorate: (r) => ({ ...r, expires_in_days: r.expiry_date ? daysBetween(today(), r.expiry_date) : null }),
      beforeCreate: (data) => {
        const product = get(db, 'SELECT batch_tracked, shelf_life_months FROM products WHERE id = ?', data.product_id);
        if (!product?.batch_tracked) throw badRequest('This product is not lot-tracked', { product_id: 'Invalid' });
        if (data.mfg_date > today()) throw badRequest('Manufacturing date cannot be in the future', { mfg_date: 'Invalid' });
        const period = `${data.mfg_date.slice(2, 4)}${data.mfg_date.slice(5, 7)}`;
        const { value } = get<{ value: number }>(
          db,
          `INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`,
          `batch:${period}`,
        )!;
        return {
          ...data,
          batch_no: `ATW-${period}-${String(value).padStart(3, '0')}`,
          expiry_date: product.shelf_life_months ? addMonths(data.mfg_date, product.shelf_life_months) : null,
          qty_available: data.qty_produced,
        };
      },
      beforeUpdate: (data, existing) => {
        const next = { ...existing, ...data };
        if (data.qc_status === 'passed') {
          const missing = [
            next.hardness == null && 'hardness',
            next.transverse_load == null && 'transverse load',
            !next.spectro_ok && 'spectro analysis OK',
            !next.macro_ok && 'macro/micro analysis OK',
          ].filter(Boolean);
          if (missing.length) throw badRequest(`Record ${missing.join(', ')} before passing QC`, { qc_status: 'Incomplete' });
        }
        if (data.inspection_status === 'passed') {
          if (next.qc_status !== 'passed') throw badRequest('A lot must pass in-house QC before inspection can pass');
          if (!next.inspection_cert_no) throw badRequest('Enter the inspection certificate number', { inspection_cert_no: 'Required' });
          return { ...data, inspected_on: next.inspected_on ?? today() };
        }
        if (data.qc_status === 'failed' && next.inspection_status === 'passed') {
          return { ...data, inspection_status: 'rejected' };
        }
        return data;
      },
    }),
  );

  /* service & field jobs */
  const assertEligible = (employeeId: number, date: string, cert?: string | null) => {
    const issues = assignmentIssues(db, employeeId, date, cert);
    if (issues.length) throw badRequest(issues.join('. '), { assigned_to: issues[0] });
  };

  const tickets = Router();
  tickets.get('/candidates', requirePerm('tickets', 'r'), (req, res) => {
    const date = queryParam(req, 'date') ?? today();
    const type = queryParam(req, 'type') as (typeof C.TICKET_TYPES)[number] | undefined;
    const cert = queryParam(req, 'cert') ?? (type ? C.TICKET_CERT[type] : undefined);
    res.json({ date, required_cert: cert ?? null, candidates: fieldCandidates(db, date, cert) });
  });
  tickets.use(
    resourceRouter(db, {
      module: 'tickets',
      table: 'tickets',
      entity: 'ticket',
      create: ticketSchema,
      select: TICKET_SELECT,
      search: ['t.ticket_no', 't.title', 'a.name', 't.site_location'],
      filters: {
        status: 't.status',
        type: 't.type',
        priority: 't.priority',
        assigned_to: 't.assigned_to',
        account_id: 't.account_id',
        contract_id: 't.contract_id',
        open: () => [`t.status NOT IN ('resolved','closed')`, []],
        assigned_me: (_v, ctx) => ['t.assigned_to = ?', [ctx.user.employeeId ?? -1]],
      },
      sorts: { scheduled: 't.scheduled_date', priority: `instr('low medium high critical', t.priority)`, created: 't.created_at' },
      defaultSort: `t.status IN ('resolved','closed'), instr('critical high medium low', t.priority), t.scheduled_date`,
      title: (r) => `${r.ticket_no} ${r.title}`,
      beforeCreate: (data, ctx) => {
        const required = data.required_cert ?? C.TICKET_CERT[data.type as keyof typeof C.TICKET_CERT] ?? null;
        if (data.assigned_to) assertEligible(data.assigned_to, data.scheduled_date ?? today(), required);
        return {
          ...data,
          ticket_no: docNumber(db, 'SR'),
          owner_id: ctx.user.employeeId,
          required_cert: required,
          status: data.status ?? (data.assigned_to ? 'assigned' : 'open'),
        };
      },
      beforeUpdate: (data, existing, ctx) => {
        const me = ctx.user.employeeId;
        if (OWNER_RESTRICTED.includes(ctx.user.role) && existing.assigned_to != null && existing.assigned_to !== me && existing.owner_id !== me) {
          throw forbidden('This job is assigned to someone else');
        }
        const next = { ...existing, ...data };
        const reassigned = ['assigned_to', 'scheduled_date', 'required_cert'].some((k) => k in data && data[k] !== existing[k]);
        if (reassigned && next.assigned_to) assertEligible(next.assigned_to, next.scheduled_date ?? today(), next.required_cert);
        const patch = { ...data };
        if ('assigned_to' in data && data.assigned_to && existing.status === 'open' && !data.status) patch.status = 'assigned';
        if ('assigned_to' in data && !data.assigned_to && existing.status === 'assigned') patch.status = 'open';
        const done = ['resolved', 'closed'];
        if (data.status && done.includes(data.status) && !done.includes(existing.status)) {
          if (!next.resolution) throw badRequest('Describe how the issue was resolved', { resolution: 'Required' });
          patch.resolved_at = new Date().toISOString();
        }
        if (data.status && !done.includes(data.status)) patch.resolved_at = null;
        return patch;
      },
      afterUpdate: (row, existing) => {
        if (row.contract_id && row.status === 'resolved' && existing.status !== 'resolved') {
          const contract = get(db, 'SELECT visit_frequency_days, next_visit_date FROM amc_contracts WHERE id = ?', row.contract_id);
          if (contract && (!contract.next_visit_date || contract.next_visit_date <= today())) {
            update(db, 'amc_contracts', row.contract_id, { next_visit_date: addDays(today(), contract.visit_frequency_days) });
          }
        }
      },
    }),
  );
  router.use('/tickets', tickets);

  /* AMC contracts */
  const amc = Router();
  amc.post('/:id/schedule-visit', requirePerm('tickets', 'c'), (req, res) => {
    const id = idParam(req);
    const contract = get(db, 'SELECT * FROM amc_contracts WHERE id = ?', id);
    if (!contract) throw notFound('AMC contract');
    const input = z.object({ date: f.reqDate, assigned_to: f.id }).parse(req.body ?? {});
    if (contract.cancelled || contract.end_date < input.date) throw conflict('The contract does not cover that date');
    if (input.assigned_to) assertEligible(input.assigned_to, input.date);
    const ticketId = tx(db, () => {
      const ticketId = insert(db, 'tickets', {
        ticket_no: docNumber(db, 'SR'),
        account_id: contract.account_id,
        contract_id: id,
        product_id: contract.product_id,
        type: 'Preventive Maintenance',
        title: `AMC visit — ${contract.title}`,
        site_location: contract.site,
        status: input.assigned_to ? 'assigned' : 'open',
        assigned_to: input.assigned_to,
        scheduled_date: input.date,
        owner_id: req.user!.employeeId,
      });
      update(db, 'amc_contracts', id, { next_visit_date: addDays(input.date, contract.visit_frequency_days) });
      audit(db, req.user, 'create', 'ticket', ticketId, `AMC visit for ${contract.contract_no}`);
      return ticketId;
    });
    res.status(201).json(get(db, `${TICKET_SELECT} WHERE t.id = ?`, ticketId));
  });

  const checkDates = (row: Row) => {
    if (row.end_date <= row.start_date) throw badRequest('End date must be after the start date', { end_date: 'Invalid' });
  };
  amc.use(
    resourceRouter(db, {
      module: 'amc',
      table: 'amc_contracts',
      entity: 'amc',
      create: amcSchema,
      select: `SELECT t.*, a.name AS account_name, p.name AS product_name, o.name AS owner_name,
          (SELECT COUNT(*) FROM tickets x WHERE x.contract_id = t.id) AS visits
        FROM amc_contracts t JOIN accounts a ON a.id = t.account_id
        LEFT JOIN products p ON p.id = t.product_id LEFT JOIN employees o ON o.id = t.owner_id`,
      search: ['t.contract_no', 't.title', 'a.name', 't.site'],
      filters: {
        account_id: 't.account_id',
        state: (value) => {
          const date = today();
          if (value === 'expired') return ['t.cancelled = 0 AND t.end_date < ?', [date]];
          if (value === 'expiring') return ['t.cancelled = 0 AND t.end_date BETWEEN ? AND ?', [date, addDays(date, 60)]];
          return ['t.cancelled = 0 AND t.end_date >= ?', [date]];
        },
      },
      sorts: { end: 't.end_date', value: 't.value', visit: 't.next_visit_date' },
      defaultSort: 't.cancelled, t.end_date',
      ownerColumn: 'owner_id',
      title: (r) => `${r.contract_no} ${r.title}`,
      decorate: decorateAmc,
      beforeCreate: (data) => {
        checkDates(data);
        return {
          ...data,
          contract_no: docNumber(db, 'AMC', data.start_date),
          next_visit_date: data.next_visit_date ?? addDays(data.start_date, data.visit_frequency_days ?? 90),
        };
      },
      beforeUpdate: (data, existing) => (checkDates({ ...existing, ...data }), data),
    }),
  );
  router.use('/amc', amc);

  /* AT weld register: lot → welder → USFD → warranty */
  const welds = Router();
  welds.get('/options', requirePerm('welds', 'r'), (req, res) => {
    const date = queryParam(req, 'date') ?? today();
    const certified = (cert: string) =>
      all<{ id: number; name: string }>(db, `SELECT id, name FROM employees WHERE status != 'inactive' ORDER BY name`).filter(
        (e) => validCert(db, e.id, cert, date),
      );
    res.json({
      welders: certified(WELDER_CERT),
      testers: certified(TESTER_CERT),
      batches: all(
        db,
        `SELECT b.id, b.batch_no, b.rail_section, b.rail_grade, b.qty_available, p.name AS product_name
         FROM batches b JOIN products p ON p.id = b.product_id
         WHERE b.qc_status = 'passed' AND b.inspection_status = 'passed' AND b.qty_available >= 1
           AND b.mfg_date <= ? AND (b.expiry_date IS NULL OR b.expiry_date >= ?)
         ORDER BY b.mfg_date`,
        date,
        date,
      ),
    });
  });
  welds.get('/summary', requirePerm('welds', 'r'), (_req, res) => {
    res.json({
      totals: get(
        db,
        `SELECT COUNT(*) AS total, COALESCE(SUM(usfd_status = 'passed'), 0) AS passed,
           COALESCE(SUM(usfd_status = 'pending'), 0) AS pending, COALESCE(SUM(usfd_status = 'defective'), 0) AS defective
         FROM welds`,
      ),
      byWelder: all(
        db,
        `SELECT e.id, e.name, COUNT(*) AS total, SUM(t.usfd_status = 'passed') AS passed,
           SUM(t.usfd_status = 'defective') AS defective
         FROM welds t JOIN employees e ON e.id = t.welder_id GROUP BY e.id ORDER BY total DESC LIMIT 8`,
      ),
    });
  });
  welds.use(
    resourceRouter(db, {
      module: 'welds',
      table: 'welds',
      entity: 'weld',
      create: weldCreateSchema,
      update: weldUpdateSchema,
      select: WELD_SELECT,
      search: ['t.weld_no', 't.project', 't.section', 't.km_post', 'b.batch_no', 'w.name', 'a.name'],
      filters: {
        account_id: 't.account_id',
        usfd_status: 't.usfd_status',
        welder_id: 't.welder_id',
        batch_id: 't.batch_id',
        joint_status: 't.joint_status',
      },
      sorts: { date: 't.welded_on', weld: 't.weld_no' },
      defaultSort: 't.welded_on DESC',
      title: (r) => r.weld_no,
      decorate: (r) => ({ ...r, under_warranty: r.warranty_till ? r.warranty_till >= today() : false }),
      beforeCreate: (data) => {
        const date = data.welded_on as string;
        if (date > today()) throw badRequest('Welding date cannot be in the future', { welded_on: 'Invalid' });
        if (!validCert(db, data.welder_id, WELDER_CERT, date)) {
          throw badRequest(`The welder has no valid ${WELDER_CERT} certificate on ${date}`, { welder_id: 'Not certified' });
        }
        if (data.batch_id) {
          const lot = get(db, 'SELECT * FROM batches WHERE id = ?', data.batch_id);
          if (!lot || lot.qc_status !== 'passed' || lot.inspection_status !== 'passed') {
            throw badRequest('Only QC-passed and inspected portion lots can be used', { batch_id: 'Not cleared' });
          }
          if (lot.mfg_date > date || (lot.expiry_date && lot.expiry_date < date)) {
            throw badRequest(`Lot ${lot.batch_no} was not valid on ${date}`, { batch_id: 'Expired' });
          }
          if (lot.qty_available < 1) throw badRequest(`Lot ${lot.batch_no} has no portions left`, { batch_id: 'Empty' });
          run(db, 'UPDATE batches SET qty_available = qty_available - 1 WHERE id = ?', lot.id);
        }
        const fy = financialYear(date);
        const { value } = get<{ value: number }>(
          db,
          `INSERT INTO counters (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`,
          `weld:${fy}`,
        )!;
        const { weldWarrantyMonths } = getSetting(db, 'policy', C.DEFAULT_POLICY);
        return { ...data, weld_no: `WLD/${fy}/${String(value).padStart(5, '0')}`, warranty_till: addMonths(date, weldWarrantyMonths) };
      },
      beforeUpdate: (data, existing) => {
        const next = { ...existing, ...data };
        if (next.usfd_status !== 'pending' && ['usfd_status', 'usfd_by', 'usfd_tested_on'].some((k) => k in data)) {
          const testedOn = next.usfd_tested_on ?? today();
          if (!next.usfd_by) throw badRequest('Who carried out the USFD test?', { usfd_by: 'Required' });
          if (testedOn < next.welded_on) throw badRequest('USFD test cannot be before welding', { usfd_tested_on: 'Invalid' });
          if (!validCert(db, next.usfd_by, TESTER_CERT, testedOn)) {
            throw badRequest(`Tester has no valid ${TESTER_CERT} certificate on ${testedOn}`, { usfd_by: 'Not certified' });
          }
          return { ...data, usfd_tested_on: testedOn };
        }
        if (data.usfd_status === 'pending') return { ...data, usfd_by: null, usfd_tested_on: null };
        return data;
      },
      beforeDelete: (existing) => {
        if (existing.batch_id) run(db, 'UPDATE batches SET qty_available = qty_available + 1 WHERE id = ?', existing.batch_id);
      },
    }),
  );
  router.use('/welds', welds);

  return router;
}
