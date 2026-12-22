import { Router, type Request } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { destroyUserSessions, requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { sendCsv } from '../lib/csv.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { leaveOn } from '../lib/hr.js';
import { salesPerformance } from '../lib/performance.js';
import { can } from '../lib/permissions.js';
import { audit, docNumber } from '../lib/records.js';
import { idParam, listRows, queryParam, resourceRouter } from '../lib/resource.js';
import { addDays, clockTime, daysBetween, financialYear, today, workingDays } from '../lib/time.js';

const employeeSchema = z.object({
  emp_code: f.reqText(20),
  name: f.reqText(150),
  designation: f.text(150),
  department: f.reqOneOf(C.DEPARTMENTS),
  email: f.email,
  phone: f.phone,
  location: f.text(150),
  manager_id: f.id,
  date_of_joining: f.date,
  status: f.optOneOf(C.EMPLOYEE_STATUSES),
  annual_target: f.optNum(0),
  incentive_percent: f.optNum(0, 100),
});

const EMPLOYEE_SELECT = `
  SELECT t.*, m.name AS manager_name, u.role AS user_role, u.email AS login_email, u.active AS login_active
  FROM employees t
  LEFT JOIN employees m ON m.id = t.manager_id
  LEFT JOIN users u ON u.employee_id = t.id`;

const certSchema = z.object({
  employee_id: f.reqId,
  type: f.reqOneOf(C.CERT_TYPES),
  certificate_no: f.text(100),
  issued_by: f.text(150),
  issued_on: f.date,
  valid_till: f.date,
  notes: f.text(1000),
});

export const decorateCert = (row: Row) => {
  const days = row.valid_till ? daysBetween(today(), row.valid_till) : null;
  return { ...row, days_left: days, state: days === null ? 'valid' : days < 0 ? 'expired' : days <= 60 ? 'expiring' : 'valid' };
};

const leaveSchema = z.object({
  employee_id: f.id,
  type: f.reqOneOf(C.LEAVE_TYPES),
  from_date: f.reqDate,
  to_date: f.reqDate,
  reason: f.text(500),
});

const LEAVE_SELECT = `
  SELECT t.*, e.name AS employee_name, e.department, e.manager_id, u.name AS decided_by_name
  FROM leaves t JOIN employees e ON e.id = t.employee_id
  LEFT JOIN users u ON u.id = t.decided_by`;

const expenseSchema = z.object({
  spent_on: f.reqDate,
  category: f.reqOneOf(C.EXPENSE_CATEGORIES),
  amount: f.reqNum(1, 1e8),
  description: f.reqText(500),
  related_type: f.oneOf(['account', 'lead', 'opportunity', 'tender', 'ticket', 'amc']),
  related_id: f.id,
});

const EXPENSE_SELECT = `
  SELECT t.*, e.name AS employee_name, e.emp_code, e.manager_id, u.name AS decided_by_name,
    CASE t.related_type
      WHEN 'account' THEN (SELECT name FROM accounts WHERE id = t.related_id)
      WHEN 'lead' THEN (SELECT lead_no FROM leads WHERE id = t.related_id)
      WHEN 'opportunity' THEN (SELECT title FROM opportunities WHERE id = t.related_id)
      WHEN 'tender' THEN (SELECT tender_no FROM tenders WHERE id = t.related_id)
      WHEN 'ticket' THEN (SELECT ticket_no || ' ' || title FROM tickets WHERE id = t.related_id)
      WHEN 'amc' THEN (SELECT contract_no FROM amc_contracts WHERE id = t.related_id)
    END AS related_label
  FROM expenses t JOIN employees e ON e.id = t.employee_id
  LEFT JOIN users u ON u.id = t.decided_by`;

const me = (req: Request) => {
  if (!req.user!.employeeId) throw badRequest('Your login is not linked to an employee record. Ask HR to link it.');
  return req.user!.employeeId;
};

export function hrRoutes(db: DB) {
  const router = Router();

  const visibleEmployee = (req: Request, row: Row) => {
    if (can(req.user!.role, 'incentives', 'r') || row.id === req.user!.employeeId) return row;
    const { annual_target: _t, incentive_percent: _i, ...rest } = row;
    return rest;
  };

  /* employees */
  const employees = Router();
  employees.get('/:id/overview', (req, res) => {
    const id = req.params.id === 'me' ? me(req) : idParam(req);
    if (id !== req.user!.employeeId && !can(req.user!.role, 'employees', 'r')) throw forbidden();
    const employee = get(db, `${EMPLOYEE_SELECT} WHERE t.id = ?`, id);
    if (!employee) throw notFound('Employee');
    const date = today();
    const performance = salesPerformance(db).find((p) => p.employee_id === id) ?? null;
    const canSeeMoney = can(req.user!.role, 'incentives', 'r') || id === req.user!.employeeId;
    res.json({
      employee: visibleEmployee(req, employee),
      on_leave: leaveOn(db, id, date) ?? null,
      certifications: all(db, 'SELECT * FROM certifications WHERE employee_id = ? ORDER BY valid_till', id).map(decorateCert),
      leaves: all(db, 'SELECT * FROM leaves WHERE employee_id = ? ORDER BY from_date DESC LIMIT 10', id),
      attendance: all(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date >= ? ORDER BY date DESC', id, addDays(date, -30)),
      workload: get(
        db,
        `SELECT
          (SELECT COUNT(*) FROM leads WHERE owner_id = ?1 AND status IN ('new','contacted','qualified')) AS open_leads,
          (SELECT COUNT(*) FROM opportunities WHERE owner_id = ?1 AND stage NOT IN ('won','lost')) AS open_deals,
          (SELECT COALESCE(SUM(value), 0) FROM opportunities WHERE owner_id = ?1 AND stage NOT IN ('won','lost')) AS pipeline,
          (SELECT COUNT(*) FROM tenders WHERE owner_id = ?1 AND status IN ('identified','preparing')) AS open_tenders,
          (SELECT COUNT(*) FROM tickets WHERE assigned_to = ?1 AND status NOT IN ('resolved','closed')) AS open_jobs,
          (SELECT COUNT(*) FROM activities WHERE owner_id = ?1 AND status = 'planned' AND due_date < ?2) AS overdue,
          (SELECT COUNT(*) FROM welds WHERE welder_id = ?1) AS welds,
          (SELECT COUNT(*) FROM welds WHERE welder_id = ?1 AND usfd_status = 'defective') AS weld_defects`,
        id,
        date,
      ),
      jobs: all(
        db,
        `SELECT t.id, t.ticket_no, t.title, t.scheduled_date, t.status, t.priority, a.name AS account_name
         FROM tickets t JOIN accounts a ON a.id = t.account_id
         WHERE t.assigned_to = ? AND t.status NOT IN ('resolved','closed') ORDER BY t.scheduled_date`,
        id,
      ),
      performance: canSeeMoney ? performance : null,
      expenses: canSeeMoney ? all(db, 'SELECT * FROM expenses WHERE employee_id = ? ORDER BY spent_on DESC LIMIT 10', id) : [],
    });
  });

  employees.use(
    resourceRouter(db, {
      module: 'employees',
      table: 'employees',
      entity: 'employee',
      create: employeeSchema,
      select: EMPLOYEE_SELECT,
      search: ['t.name', 't.emp_code', 't.designation', 't.email', 't.phone'],
      filters: { department: 't.department', status: 't.status' },
      sorts: { name: 't.name', code: 't.emp_code', department: 't.department', joined: 't.date_of_joining' },
      defaultSort: 't.emp_code ASC',
      title: (r) => `${r.emp_code} ${r.name}`,
      decorate: (row, ctx) => visibleEmployee(ctx.req, row),
      beforeUpdate: (data, existing) => {
        if (data.manager_id && data.manager_id === existing.id) throw badRequest('Someone cannot report to themselves', { manager_id: 'Invalid' });
        return data;
      },
      // Offboarding: an inactive employee must lose CRM access immediately.
      afterUpdate: (row, existing, ctx) => {
        if (row.status === 'inactive' && existing.status !== 'inactive') {
          const user = get<{ id: number }>(db, 'SELECT id FROM users WHERE employee_id = ?', row.id);
          if (user && user.id !== ctx.user.id) {
            run(db, 'UPDATE users SET active = 0 WHERE id = ?', user.id);
            destroyUserSessions(db, user.id);
            audit(db, ctx.user, 'update', 'user', user.id, `Login disabled — ${row.name} marked inactive in HR`);
          }
        }
      },
    }),
  );
  router.use('/employees', employees);

  /* certifications */
  router.use(
    '/certifications',
    resourceRouter(db, {
      module: 'certifications',
      table: 'certifications',
      entity: 'certification',
      create: certSchema,
      select: 'SELECT t.*, e.name AS employee_name, e.department FROM certifications t JOIN employees e ON e.id = t.employee_id',
      search: ['e.name', 't.certificate_no', 't.type'],
      filters: {
        type: 't.type',
        employee_id: 't.employee_id',
        state: (value) => {
          const date = today();
          if (value === 'expired') return ['t.valid_till < ?', [date]];
          if (value === 'expiring') return ['t.valid_till BETWEEN ? AND ?', [date, addDays(date, 60)]];
          return ['(t.valid_till IS NULL OR t.valid_till >= ?)', [date]];
        },
      },
      sorts: { valid: 't.valid_till', employee: 'e.name' },
      defaultSort: 't.valid_till ASC',
      title: (r) => `${r.type} — ${r.employee_name}`,
      decorate: decorateCert,
      beforeCreate: (data) => {
        if (data.issued_on && data.valid_till && data.valid_till < data.issued_on) {
          throw badRequest('Validity cannot end before the issue date', { valid_till: 'Invalid' });
        }
        return data;
      },
    }),
  );

  /* leave */
  const leaves = Router();
  leaves.get('/', (req, res) => {
    const seeAll = can(req.user!.role, 'leaves', 'r');
    res.json(
      listRows(
        { db, req, user: req.user! },
        {
          select: LEAVE_SELECT,
          search: ['e.name', 't.reason'],
          filters: { status: 't.status', employee_id: 't.employee_id' },
          sorts: { from: 't.from_date' },
          defaultSort: `t.status = 'pending' DESC, t.from_date DESC`,
        },
        seeAll ? [] : [['t.employee_id = ?', [req.user!.employeeId ?? -1]]],
      ),
    );
  });

  leaves.post('/', (req, res) => {
    const input = leaveSchema.parse(req.body ?? {});
    const onBehalf = input.employee_id && input.employee_id !== req.user!.employeeId;
    if (onBehalf && !can(req.user!.role, 'attendance', 'c')) throw forbidden('Only HR can apply leave for someone else');
    const employeeId = input.employee_id ?? me(req);
    if (input.to_date < input.from_date) throw badRequest('"To" date is before "From" date', { to_date: 'Invalid' });
    const offDays = getSetting(db, 'policy', C.DEFAULT_POLICY).weeklyOffDays;
    const days = workingDays(input.from_date, input.to_date, offDays);
    if (days === 0) throw badRequest('Those dates are all weekly offs');
    if (days > 60) throw badRequest('Leave longer than 60 working days needs HR to handle it separately');
    const overlap = get(
      db,
      `SELECT from_date, to_date FROM leaves WHERE employee_id = ? AND status IN ('pending','approved') AND from_date <= ? AND to_date >= ?`,
      employeeId,
      input.to_date,
      input.from_date,
    );
    if (overlap) throw conflict(`Overlaps existing leave ${overlap.from_date} to ${overlap.to_date}`);
    const id = tx(db, () => {
      const id = insert(db, 'leaves', { ...input, employee_id: employeeId, days });
      audit(db, req.user, 'create', 'leave', id, `${input.type} ${input.from_date} → ${input.to_date}`);
      return id;
    });
    res.status(201).json(get(db, `${LEAVE_SELECT} WHERE t.id = ?`, id));
  });

  const assertCanDecide = (req: Request, row: Row) => {
    if (row.employee_id === req.user!.employeeId && req.user!.role !== 'admin') throw forbidden('You cannot approve your own request');
    if (req.user!.role === 'sales_manager' && row.manager_id !== req.user!.employeeId) {
      throw forbidden('You can only decide requests from your own team');
    }
  };

  leaves.post('/:id/decide', requirePerm('leaves', 'a'), (req, res) => {
    const id = idParam(req);
    const leave = get(db, `${LEAVE_SELECT} WHERE t.id = ?`, id);
    if (!leave) throw notFound('Leave request');
    if (leave.status !== 'pending') throw conflict(`This request is already ${leave.status}`);
    assertCanDecide(req, leave);
    const { status } = z.object({ status: z.enum(['approved', 'rejected']) }).parse(req.body ?? {});
    tx(db, () => {
      update(db, 'leaves', id, { status, decided_by: req.user!.id, decided_at: new Date().toISOString() });
      audit(db, req.user, status === 'approved' ? 'approve' : 'reject', 'leave', id, `${leave.employee_name}: ${leave.from_date} → ${leave.to_date}`);
    });
    // Surface CRM work that now needs a new owner.
    const conflicts =
      status === 'approved'
        ? {
            jobs: all(
              db,
              `SELECT id, ticket_no, title, scheduled_date FROM tickets
               WHERE assigned_to = ? AND status NOT IN ('resolved','closed') AND scheduled_date BETWEEN ? AND ?`,
              leave.employee_id,
              leave.from_date,
              leave.to_date,
            ),
            followUps: all(
              db,
              `SELECT id, subject, due_date FROM activities WHERE owner_id = ? AND status = 'planned' AND due_date BETWEEN ? AND ?`,
              leave.employee_id,
              leave.from_date,
              leave.to_date,
            ),
          }
        : { jobs: [], followUps: [] };
    res.json({ leave: get(db, `${LEAVE_SELECT} WHERE t.id = ?`, id), conflicts });
  });

  leaves.post('/:id/cancel', (req, res) => {
    const id = idParam(req);
    const leave = get(db, `${LEAVE_SELECT} WHERE t.id = ?`, id);
    if (!leave) throw notFound('Leave request');
    const own = leave.employee_id === req.user!.employeeId;
    const hr = can(req.user!.role, 'attendance', 'c');
    if (!own && !hr) throw forbidden();
    if (!['pending', 'approved'].includes(leave.status)) throw conflict(`This request is already ${leave.status}`);
    if (leave.status === 'approved' && leave.from_date <= today() && !hr) throw conflict('Ask HR to cancel leave that has started');
    update(db, 'leaves', id, { status: 'cancelled' });
    audit(db, req.user, 'cancel', 'leave', id, leave.employee_name);
    res.json(get(db, `${LEAVE_SELECT} WHERE t.id = ?`, id));
  });
  router.use('/leaves', leaves);

  /* attendance */
  const attendance = Router();
  attendance.get('/me', (req, res) => {
    const employeeId = me(req);
    const date = today();
    res.json({
      date,
      today: get(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date = ?', employeeId, date) ?? null,
      on_leave: leaveOn(db, employeeId, date) ?? null,
      history: all(db, 'SELECT * FROM attendance WHERE employee_id = ? ORDER BY date DESC LIMIT 14', employeeId),
    });
  });

  attendance.get('/', requirePerm('attendance', 'r'), (req, res) => {
    const date = queryParam(req, 'date') ?? today();
    res.json({
      date,
      items: all(
        db,
        `SELECT e.id AS employee_id, e.emp_code, e.name, e.department, e.designation,
           a.status, a.check_in, a.check_out, a.location,
           (SELECT type FROM leaves l WHERE l.employee_id = e.id AND l.status = 'approved' AND ?1 BETWEEN l.from_date AND l.to_date) AS leave_type
         FROM employees e LEFT JOIN attendance a ON a.employee_id = e.id AND a.date = ?1
         WHERE e.status != 'inactive' ORDER BY e.department, e.name`,
        date,
      ),
    });
  });

  attendance.post('/check-in', (req, res) => {
    const employeeId = me(req);
    const input = z
      .object({ status: f.optOneOf(['present', 'site_duty', 'wfh']), location: f.text(200) })
      .parse(req.body ?? {});
    const date = today();
    if (leaveOn(db, employeeId, date)) throw conflict("You're on approved leave today");
    const existing = get(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date = ?', employeeId, date);
    if (existing?.check_in) throw conflict(`Already checked in at ${existing.check_in}`);
    const record = { status: input.status ?? 'present', check_in: clockTime(), location: input.location };
    if (existing) update(db, 'attendance', existing.id, record, false);
    else insert(db, 'attendance', { employee_id: employeeId, date, ...record });
    res.status(201).json(get(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date = ?', employeeId, date));
  });

  attendance.post('/check-out', (req, res) => {
    const employeeId = me(req);
    const row = get(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date = ?', employeeId, today());
    if (!row?.check_in) throw conflict('Check in first');
    if (row.check_out) throw conflict(`Already checked out at ${row.check_out}`);
    update(db, 'attendance', row.id, { check_out: clockTime() }, false);
    res.json(get(db, 'SELECT * FROM attendance WHERE id = ?', row.id));
  });

  attendance.put('/', requirePerm('attendance', 'u'), (req, res) => {
    const input = z
      .object({
        employee_id: f.reqId,
        date: f.reqDate,
        status: z.enum(['present', 'site_duty', 'wfh', 'half_day', 'absent']),
        check_in: f.text(5),
        check_out: f.text(5),
        location: f.text(200),
      })
      .parse(req.body ?? {});
    const existing = get(db, 'SELECT id FROM attendance WHERE employee_id = ? AND date = ?', input.employee_id, input.date);
    if (existing) update(db, 'attendance', existing.id, input, false);
    else insert(db, 'attendance', input);
    audit(db, req.user, 'update', 'attendance', input.employee_id, `${input.date}: ${input.status}`);
    res.json(get(db, 'SELECT * FROM attendance WHERE employee_id = ? AND date = ?', input.employee_id, input.date));
  });
  router.use('/attendance', attendance);

  /* expense claims */
  const expenses = Router();
  expenses.get('/', (req, res) => {
    const seeAll = can(req.user!.role, 'expenses', 'r');
    res.json(
      listRows(
        { db, req, user: req.user! },
        {
          select: EXPENSE_SELECT,
          search: ['e.name', 't.description', 't.claim_no'],
          filters: { status: 't.status', employee_id: 't.employee_id', category: 't.category' },
          sorts: { date: 't.spent_on', amount: 't.amount' },
          defaultSort: `t.status = 'submitted' DESC, t.spent_on DESC`,
        },
        seeAll ? [] : [['t.employee_id = ?', [req.user!.employeeId ?? -1]]],
      ),
    );
  });

  expenses.post('/', (req, res) => {
    const employeeId = me(req);
    const input = expenseSchema.parse(req.body ?? {});
    if (input.spent_on > today()) throw badRequest('Expense date cannot be in the future', { spent_on: 'Invalid' });
    const id = tx(db, () => {
      const id = insert(db, 'expenses', { ...input, employee_id: employeeId, claim_no: docNumber(db, 'EXP', input.spent_on) });
      audit(db, req.user, 'create', 'expense', id, `₹${input.amount} ${input.category}`);
      return id;
    });
    res.status(201).json(get(db, `${EXPENSE_SELECT} WHERE t.id = ?`, id));
  });

  const findExpense = (id: number) => {
    const row = get(db, `${EXPENSE_SELECT} WHERE t.id = ?`, id);
    if (!row) throw notFound('Expense claim');
    return row;
  };

  expenses.post('/:id/decide', requirePerm('expenses', 'a'), (req, res) => {
    if (!['admin', 'hr', 'sales_manager'].includes(req.user!.role)) throw forbidden('Approvals are done by HR or your manager');
    const id = idParam(req);
    const claim = findExpense(id);
    if (claim.status !== 'submitted') throw conflict(`This claim is already ${claim.status}`);
    assertCanDecide(req, claim);
    const { status } = z.object({ status: z.enum(['approved', 'rejected']) }).parse(req.body ?? {});
    update(db, 'expenses', id, { status, decided_by: req.user!.id, decided_at: new Date().toISOString() });
    audit(db, req.user, status === 'approved' ? 'approve' : 'reject', 'expense', id, claim.claim_no);
    res.json(findExpense(id));
  });

  expenses.post('/:id/pay', requirePerm('expenses', 'a'), (req, res) => {
    if (!['admin', 'accounts'].includes(req.user!.role)) throw forbidden('Only Accounts can mark claims as paid');
    const id = idParam(req);
    const claim = findExpense(id);
    if (claim.status !== 'approved') throw conflict('Only approved claims can be paid');
    update(db, 'expenses', id, { status: 'paid', paid_at: new Date().toISOString() });
    audit(db, req.user, 'pay', 'expense', id, claim.claim_no);
    res.json(findExpense(id));
  });

  expenses.delete('/:id', (req, res) => {
    const id = idParam(req);
    const claim = findExpense(id);
    if (claim.employee_id !== req.user!.employeeId && req.user!.role !== 'admin') throw forbidden();
    if (claim.status !== 'submitted') throw conflict('Only pending claims can be withdrawn');
    run(db, 'DELETE FROM expenses WHERE id = ?', id);
    audit(db, req.user, 'delete', 'expense', id, claim.claim_no);
    res.status(204).end();
  });
  router.use('/expenses', expenses);

  /* targets & incentives (payroll input) */
  const incentiveRows = (req: Request) => {
    const fy = queryParam(req, 'fy') ?? financialYear(today());
    if (!/^\d{4}-\d{2}$/.test(fy)) throw badRequest('Use a financial year like 2026-27');
    const rows = salesPerformance(db, fy);
    return { fy, rows: can(req.user!.role, 'incentives', 'r') ? rows : rows.filter((r) => r.employee_id === req.user!.employeeId) };
  };
  router.get('/incentives', (req, res) => {
    const { fy, rows } = incentiveRows(req);
    res.json({ fy, items: rows, policy: getSetting(db, 'policy', C.DEFAULT_POLICY) });
  });
  router.get('/incentives/export.csv', requirePerm('incentives', 'r'), (req, res) => {
    const { fy, rows } = incentiveRows(req);
    sendCsv(res, `incentives-${fy}.csv`, rows, [
      ['emp_code', 'Emp Code'], ['name', 'Name'], ['department', 'Department'], ['target', 'Annual Target'],
      ['achieved', 'Achieved (ex-GST)'], ['percent', 'Achievement %'], ['incentive_percent', 'Incentive %'],
      ['incentive', 'Incentive Payable'], ['reimbursable', 'Approved Expenses'],
    ]);
  });

  return router;
}
