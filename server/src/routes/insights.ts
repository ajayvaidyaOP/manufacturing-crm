import { Router, type Request } from 'express';
import { all, get, getSetting, type DB, type Row } from '../db/index.js';
import { requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { sendCsv } from '../lib/csv.js';
import { forbidden, notFound } from '../lib/errors.js';
import { round2 } from '../lib/gst.js';
import { salesPerformance } from '../lib/performance.js';
import { can, type Module } from '../lib/permissions.js';
import { queryParam } from '../lib/resource.js';
import { addDays, addMonths, daysBetween, financialYear, fyRange, today } from '../lib/time.js';
import { OPEN_TENDER } from './crm.js';
import { availableStockSql } from './ops.js';

const scalar = (db: DB, sql: string, ...params: unknown[]) => Number(get(db, sql, ...params)?.v ?? 0);

/** Taxable (ex-GST) INR value of each non-cancelled order. */
const ORDER_VALUES = `
  SELECT o.id, o.order_date, o.account_id, o.owner_id,
    (SELECT COALESCE(SUM(i.amount), 0) FROM order_items i WHERE i.order_id = o.id) * o.exchange_rate AS value
  FROM orders o WHERE o.status != 'cancelled'`;

const RECEIVABLE = `SELECT COALESCE(SUM((total - amount_received) * exchange_rate), 0) AS v FROM orders
  WHERE status NOT IN ('cancelled') AND total - amount_received > 0.5`;

function monthlySales(db: DB, months = 9) {
  const date = today();
  const first = addMonths(`${date.slice(0, 7)}-01`, -(months - 1));
  const rows = all<{ month: string; value: number }>(
    db,
    `SELECT substr(order_date, 1, 7) AS month, SUM(value) AS value FROM (${ORDER_VALUES}) WHERE order_date >= ? GROUP BY month`,
    first,
  );
  return Array.from({ length: months }, (_, i) => {
    const month = addMonths(first, i).slice(0, 7);
    return { month, value: round2(rows.find((r) => r.month === month)?.value ?? 0) };
  });
}

const salesByCategory = (db: DB, start: string, end: string) =>
  all(
    db,
    `SELECT COALESCE(p.category, 'Other') AS category, ROUND(SUM(i.amount * o.exchange_rate)) AS value
     FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id
     WHERE o.status != 'cancelled' AND o.order_date BETWEEN ? AND ?
     GROUP BY category ORDER BY value DESC`,
    start,
    end,
  );

const salesBySegment = (db: DB, start: string, end: string) =>
  all(
    db,
    `SELECT a.type AS segment, ROUND(SUM(v.value)) AS value FROM (${ORDER_VALUES}) v
     JOIN accounts a ON a.id = v.account_id WHERE v.order_date BETWEEN ? AND ?
     GROUP BY a.type ORDER BY value DESC`,
    start,
    end,
  );

export function insightRoutes(db: DB) {
  const router = Router();
  const may = (req: Request, module: Module) => can(req.user!.role, module, 'r');

  router.get('/dashboard', (req, res) => {
    const date = today();
    const fy = financialYear(date);
    const { start, end } = fyRange(fy);
    const me = req.user!.employeeId ?? -1;
    const kpis: Row = {};
    const charts: Row = {};
    const lists: Row = {};

    if (may(req, 'opportunities')) {
      const p = get(
        db,
        `SELECT COUNT(*) AS n, COALESCE(SUM(value), 0) AS v, COALESCE(SUM(value * probability / 100.0), 0) AS w
         FROM opportunities WHERE stage NOT IN ('won','lost')`,
      )!;
      kpis.pipeline = { count: p.n, value: p.v, weighted: round2(p.w) };
      charts.pipeline = C.OPP_STAGES.filter((s) => s !== 'lost' && s !== 'won').map((stage) => ({
        stage,
        ...get(db, 'SELECT COUNT(*) AS count, COALESCE(SUM(value), 0) AS value FROM opportunities WHERE stage = ?', stage),
      }));
    }
    if (may(req, 'orders')) {
      kpis.won = {
        value: scalar(db, `SELECT COALESCE(SUM(value), 0) AS v FROM (${ORDER_VALUES}) WHERE order_date BETWEEN ? AND ?`, start, end),
        orders: scalar(db, `SELECT COUNT(*) AS v FROM orders WHERE status != 'cancelled' AND order_date BETWEEN ? AND ?`, start, end),
        fy,
      };
      kpis.receivables = scalar(db, RECEIVABLE);
      kpis.openOrders = scalar(db, `SELECT COUNT(*) AS v FROM orders WHERE status NOT IN ('delivered','closed','cancelled')`);
      charts.monthlySales = monthlySales(db);
      charts.categories = salesByCategory(db, start, end);
      charts.segments = salesBySegment(db, start, end);
    }
    if (may(req, 'leads')) {
      kpis.leads = {
        open: scalar(db, `SELECT COUNT(*) AS v FROM leads WHERE status IN ('new','contacted','qualified')`),
        fresh: scalar(db, `SELECT COUNT(*) AS v FROM leads WHERE status = 'new'`),
      };
      charts.leadSources = all(db, 'SELECT source, COUNT(*) AS count FROM leads GROUP BY source ORDER BY count DESC');
    }
    if (may(req, 'tenders')) {
      kpis.tenders = {
        dueSoon: scalar(db, `SELECT COUNT(*) AS v FROM tenders WHERE status IN ${OPEN_TENDER} AND due_date BETWEEN ? AND ?`, date, addDays(date, 7)),
        emdBlocked: scalar(db, `SELECT COALESCE(SUM(emd_amount), 0) AS v FROM tenders WHERE emd_status IN ('paid','refund_pending')`),
        refundPending: scalar(db, `SELECT COALESCE(SUM(emd_amount), 0) AS v FROM tenders WHERE emd_status = 'refund_pending'`),
      };
      lists.tenders = all(
        db,
        `SELECT t.id, t.tender_no, t.title, t.due_date, t.status, t.authority, o.name AS owner_name
         FROM tenders t LEFT JOIN employees o ON o.id = t.owner_id
         WHERE t.status IN ${OPEN_TENDER} AND t.due_date >= ? ORDER BY t.due_date LIMIT 5`,
        date,
      ).map((t) => ({ ...t, days_left: daysBetween(date, t.due_date) }));
    }
    if (may(req, 'tickets')) {
      kpis.tickets = {
        open: scalar(db, `SELECT COUNT(*) AS v FROM tickets WHERE status NOT IN ('resolved','closed')`),
        mine: scalar(db, `SELECT COUNT(*) AS v FROM tickets WHERE status NOT IN ('resolved','closed') AND assigned_to = ?`, me),
        critical: scalar(db, `SELECT COUNT(*) AS v FROM tickets WHERE status NOT IN ('resolved','closed') AND priority IN ('high','critical')`),
      };
      lists.myJobs = all(
        db,
        `SELECT t.id, t.ticket_no, t.title, t.scheduled_date, t.priority, t.status, a.name AS account_name
         FROM tickets t JOIN accounts a ON a.id = t.account_id
         WHERE t.assigned_to = ? AND t.status NOT IN ('resolved','closed') ORDER BY t.scheduled_date LIMIT 5`,
        me,
      );
    }
    if (may(req, 'amc')) {
      kpis.amcRenewals = scalar(db, 'SELECT COUNT(*) AS v FROM amc_contracts WHERE cancelled = 0 AND end_date BETWEEN ? AND ?', date, addDays(date, 60));
    }
    if (may(req, 'welds')) {
      kpis.welds = get(
        db,
        `SELECT COUNT(*) AS total, COALESCE(SUM(usfd_status = 'pending'), 0) AS pending,
           COALESCE(SUM(usfd_status = 'passed'), 0) AS passed, COALESCE(SUM(usfd_status = 'defective'), 0) AS defective FROM welds`,
      );
    }
    if (may(req, 'batches')) {
      kpis.lots = {
        awaitingQc: scalar(db, `SELECT COUNT(*) AS v FROM batches WHERE qc_status = 'pending'`),
        awaitingInspection: scalar(db, `SELECT COUNT(*) AS v FROM batches WHERE qc_status = 'passed' AND inspection_status = 'pending'`),
        expiring: scalar(db, `SELECT COUNT(*) AS v FROM batches WHERE qty_available > 0 AND expiry_date BETWEEN ? AND ?`, date, addDays(date, 60)),
      };
    }
    if (may(req, 'products')) {
      kpis.lowStock = scalar(
        db,
        `SELECT COUNT(*) AS v FROM products t WHERE t.active = 1 AND t.reorder_level > 0 AND ${availableStockSql()} <= t.reorder_level`,
      );
    }

    // HR pulse — everyone can see who is around; details are gated elsewhere.
    lists.team = {
      onLeave: all(
        db,
        `SELECT e.id, e.name, e.department, l.type, l.to_date FROM leaves l JOIN employees e ON e.id = l.employee_id
         WHERE l.status = 'approved' AND ? BETWEEN l.from_date AND l.to_date ORDER BY e.name`,
        date,
      ),
      onSite: all(
        db,
        `SELECT e.id, e.name, a.location FROM attendance a JOIN employees e ON e.id = a.employee_id
         WHERE a.date = ? AND a.status = 'site_duty' ORDER BY e.name`,
        date,
      ),
      present: scalar(db, `SELECT COUNT(*) AS v FROM attendance WHERE date = ? AND status != 'absent'`, date),
      headcount: scalar(db, `SELECT COUNT(*) AS v FROM employees WHERE status != 'inactive'`),
    };
    if (can(req.user!.role, 'leaves', 'a')) {
      const teamOnly = req.user!.role === 'sales_manager';
      kpis.pendingLeaves = scalar(
        db,
        `SELECT COUNT(*) AS v FROM leaves l JOIN employees e ON e.id = l.employee_id
         WHERE l.status = 'pending' AND (? = 0 OR e.manager_id = ?)`,
        teamOnly ? 1 : 0,
        me,
      );
    }
    if (can(req.user!.role, 'certifications', 'r')) {
      kpis.certsExpiring = scalar(db, 'SELECT COUNT(*) AS v FROM certifications WHERE valid_till <= ?', addDays(date, 60));
    }
    if (can(req.user!.role, 'employees', 'r') && can(req.user!.role, 'incentives', 'r')) {
      lists.leaderboard = salesPerformance(db, fy)
        .filter((p) => p.department === 'Sales' && p.target > 0)
        .slice(0, 6);
    }

    lists.followUps = all(
      db,
      `SELECT t.id, t.type, t.subject, t.due_date, t.due_time, t.related_type, t.related_id
       FROM activities t WHERE t.owner_id = ? AND t.status = 'planned' AND t.due_date <= ?
       ORDER BY t.due_date, t.due_time LIMIT 8`,
      me,
      date,
    );
    const mine = salesPerformance(db, fy).find((p) => p.employee_id === me);
    res.json({ today: date, fy, kpis, charts, lists, myPerformance: mine ?? null });
  });

  router.get('/notifications', (req, res) => {
    const date = today();
    const role = req.user!.role;
    const me = req.user!.employeeId ?? -1;
    const items: { type: string; severity: 'high' | 'medium' | 'low'; title: string; detail: string; link: string }[] = [];
    const push = (type: string, severity: 'high' | 'medium' | 'low', title: string, detail: string, link: string) =>
      items.push({ type, severity, title, detail, link });
    const ago = (d: string) => {
      const n = daysBetween(d, date);
      return n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
    };
    const inDays = (d: string) => {
      const n = daysBetween(date, d);
      return n < 0 ? `${-n} days ago` : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
    };

    for (const a of all(db, `SELECT id, subject, due_date FROM activities WHERE owner_id = ? AND status = 'planned' AND due_date <= ? ORDER BY due_date LIMIT 6`, me, date)) {
      push('followup', a.due_date < date ? 'high' : 'medium', a.subject, a.due_date < date ? `Overdue since ${ago(a.due_date)}` : 'Due today', '/activities');
    }
    if (can(role, 'leads', 'r')) {
      const owner = role === 'sales' ? me : null;
      for (const l of all(db, `SELECT id, lead_no, company_name, contact_name, source FROM leads WHERE status = 'new' AND (? IS NULL OR owner_id = ?) ORDER BY id DESC LIMIT 4`, owner, owner)) {
        push('lead', 'medium', `New ${l.source} lead: ${l.company_name || l.contact_name}`, l.lead_no, `/leads?open=${l.id}`);
      }
    }
    if (can(role, 'tenders', 'r')) {
      for (const t of all(db, `SELECT id, tender_no, title, due_date FROM tenders WHERE status IN ${OPEN_TENDER} AND due_date BETWEEN ? AND ? ORDER BY due_date`, date, addDays(date, 5))) {
        push('tender', 'high', `Tender closes ${inDays(t.due_date)}`, `${t.tender_no} — ${t.title}`, `/tenders?open=${t.id}`);
      }
      const emd = get(db, `SELECT COUNT(*) AS n, COALESCE(SUM(emd_amount),0) AS v FROM tenders WHERE emd_status = 'refund_pending'`)!;
      if (emd.n) push('emd', 'low', `${emd.n} EMD refund(s) pending`, `₹${Number(emd.v).toLocaleString('en-IN')} to be recovered`, '/tenders?emd=refund_pending');
    }
    if (can(role, 'quotations', 'a')) {
      for (const q of all(db, `SELECT q.id, q.quote_no, a.name FROM quotations q JOIN accounts a ON a.id = q.account_id WHERE q.approval_status = 'pending' AND q.status = 'draft'`)) {
        push('approval', 'high', 'Discount approval needed', `${q.quote_no} — ${q.name}`, `/quotations/${q.id}`);
      }
    }
    if (can(role, 'leaves', 'a')) {
      const teamOnly = role === 'sales_manager' ? 1 : 0;
      for (const l of all(db, `SELECT l.id, e.name, l.from_date FROM leaves l JOIN employees e ON e.id = l.employee_id WHERE l.status = 'pending' AND (? = 0 OR e.manager_id = ?) LIMIT 5`, teamOnly, me)) {
        push('leave', 'medium', `${l.name} requested leave`, `From ${l.from_date}`, '/hr/leave');
      }
    }
    if (can(role, 'expenses', 'a')) {
      const pending = scalar(db, `SELECT COUNT(*) AS v FROM expenses WHERE status = ?`, role === 'accounts' ? 'approved' : 'submitted');
      if (pending) push('expense', 'low', `${pending} expense claim(s) ${role === 'accounts' ? 'to pay' : 'awaiting approval'}`, 'HR → Expenses', '/hr/expenses');
    }
    for (const c of all(
      db,
      `SELECT c.id, c.type, c.valid_till, e.name, e.id AS employee_id FROM certifications c JOIN employees e ON e.id = c.employee_id
       WHERE e.status != 'inactive' AND c.valid_till <= ? AND (? = 1 OR c.employee_id = ?) ORDER BY c.valid_till LIMIT 6`,
      addDays(date, 45),
      can(role, 'certifications', 'r') ? 1 : 0,
      me,
    )) {
      push('cert', c.valid_till < date ? 'high' : 'medium', `${c.name}: ${c.type}`, c.valid_till < date ? `Expired ${ago(c.valid_till)}` : `Expires ${inDays(c.valid_till)}`, `/hr/employees/${c.employee_id}`);
    }
    if (can(role, 'amc', 'r')) {
      for (const m of all(db, `SELECT id, contract_no, title, end_date FROM amc_contracts WHERE cancelled = 0 AND end_date BETWEEN ? AND ?`, date, addDays(date, 60))) {
        push('amc', 'medium', `AMC ends ${inDays(m.end_date)}`, `${m.contract_no} — ${m.title}`, `/amc?open=${m.id}`);
      }
    }
    if (can(role, 'batches', 'u')) {
      const lots = scalar(db, `SELECT COUNT(*) AS v FROM batches WHERE qc_status = 'pending'`);
      if (lots) push('qc', 'medium', `${lots} production lot(s) awaiting QC`, 'Enter test results', '/production');
    }
    if (can(role, 'products', 'u')) {
      for (const p of all(db, `SELECT t.id, t.name, ${availableStockSql()} AS available, t.reorder_level FROM products t WHERE t.active = 1 AND t.reorder_level > 0 AND ${availableStockSql()} <= t.reorder_level LIMIT 5`)) {
        push('stock', 'low', `Low stock: ${p.name}`, `${p.available} left (reorder at ${p.reorder_level})`, '/products?low=1');
      }
    }
    const rank = { high: 0, medium: 1, low: 2 };
    items.sort((a, b) => rank[a.severity] - rank[b.severity]);
    res.json({ items });
  });

  router.get('/search', (req, res) => {
    const q = (queryParam(req, 'q') ?? '').trim();
    if (q.length < 2) {
      res.json({ groups: [] });
      return;
    }
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const sources: [Module, string, string, (r: Row) => string][] = [
      ['accounts', 'Customers', `SELECT id, name AS title, type AS sub FROM accounts WHERE name LIKE ?1 ESCAPE '\\' OR city LIKE ?1 ESCAPE '\\' OR gstin LIKE ?1 ESCAPE '\\'`, (r) => `/accounts/${r.id}`],
      ['contacts', 'Contacts', `SELECT c.id, c.name AS title, a.name AS sub, c.account_id FROM contacts c JOIN accounts a ON a.id = c.account_id WHERE c.name LIKE ?1 ESCAPE '\\' OR c.email LIKE ?1 ESCAPE '\\' OR c.phone LIKE ?1 ESCAPE '\\'`, (r) => `/accounts/${r.account_id}`],
      ['leads', 'Leads', `SELECT id, COALESCE(company_name, contact_name) AS title, lead_no AS sub FROM leads WHERE company_name LIKE ?1 ESCAPE '\\' OR contact_name LIKE ?1 ESCAPE '\\' OR lead_no LIKE ?1 ESCAPE '\\'`, (r) => `/leads?open=${r.id}`],
      ['opportunities', 'Deals', `SELECT id, title, opp_no AS sub FROM opportunities WHERE title LIKE ?1 ESCAPE '\\' OR opp_no LIKE ?1 ESCAPE '\\'`, (r) => `/pipeline?open=${r.id}`],
      ['tenders', 'Tenders', `SELECT id, title, tender_no AS sub FROM tenders WHERE title LIKE ?1 ESCAPE '\\' OR tender_no LIKE ?1 ESCAPE '\\'`, (r) => `/tenders?open=${r.id}`],
      ['quotations', 'Quotations', `SELECT q.id, q.quote_no AS title, a.name AS sub FROM quotations q JOIN accounts a ON a.id = q.account_id WHERE q.quote_no LIKE ?1 ESCAPE '\\' OR q.subject LIKE ?1 ESCAPE '\\'`, (r) => `/quotations/${r.id}`],
      ['orders', 'Orders', `SELECT o.id, o.order_no AS title, a.name AS sub FROM orders o JOIN accounts a ON a.id = o.account_id WHERE o.order_no LIKE ?1 ESCAPE '\\' OR o.po_number LIKE ?1 ESCAPE '\\'`, (r) => `/orders/${r.id}`],
      ['products', 'Products', `SELECT id, name AS title, sku AS sub FROM products WHERE name LIKE ?1 ESCAPE '\\' OR sku LIKE ?1 ESCAPE '\\'`, (r) => `/products?open=${r.id}`],
      ['tickets', 'Service jobs', `SELECT id, title, ticket_no AS sub FROM tickets WHERE title LIKE ?1 ESCAPE '\\' OR ticket_no LIKE ?1 ESCAPE '\\'`, (r) => `/service?open=${r.id}`],
      ['welds', 'Welds', `SELECT id, weld_no AS title, COALESCE(project, section) AS sub FROM welds WHERE weld_no LIKE ?1 ESCAPE '\\' OR km_post LIKE ?1 ESCAPE '\\'`, (r) => `/welds?q=${encodeURIComponent(r.title)}`],
      ['employees', 'People', `SELECT id, name AS title, designation AS sub FROM employees WHERE name LIKE ?1 ESCAPE '\\' OR emp_code LIKE ?1 ESCAPE '\\'`, (r) => `/hr/employees/${r.id}`],
    ];
    res.json({
      groups: sources
        .filter(([module]) => may(req, module))
        .map(([, label, sql, link]) => ({
          label,
          items: all(db, `${sql} LIMIT 5`, like).map((r) => ({ id: r.id, title: r.title, sub: r.sub, link: link(r) })),
        }))
        .filter((g) => g.items.length),
    });
  });

  /* reports */
  const range = (req: Request) => {
    const fy = queryParam(req, 'fy');
    const value = fy && /^\d{4}-\d{2}$/.test(fy) ? fy : financialYear(today());
    return { fy: value, ...fyRange(value) };
  };

  router.get('/reports', requirePerm('reports', 'r'), (req, res) => {
    const { fy, start, end } = range(req);
    const receivables = all(
      db,
      `SELECT o.id, o.order_no, a.name AS account_name, (o.total - o.amount_received) * o.exchange_rate AS balance,
         COALESCE(o.dispatched_on, o.order_date) AS since
       FROM orders o JOIN accounts a ON a.id = o.account_id
       WHERE o.status != 'cancelled' AND o.total - o.amount_received > 0.5 ORDER BY since`,
    ).map((r) => ({ ...r, balance: round2(r.balance), days: daysBetween(r.since, today()) }));
    const bucket = (lo: number, hi: number) => round2(receivables.filter((r) => r.days >= lo && r.days <= hi).reduce((s, r) => s + r.balance, 0));

    const tenderStats = get(
      db,
      `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'awarded'), 0) AS won, COALESCE(SUM(status = 'lost'), 0) AS lost,
         COALESCE(SUM(CASE WHEN status = 'awarded' THEN COALESCE(bid_value, estimated_value) END), 0) AS won_value
       FROM tenders WHERE due_date BETWEEN ? AND ?`,
      start,
      end,
    )!;
    res.json({
      fy,
      monthly: all(
        db,
        `SELECT substr(order_date, 1, 7) AS month, ROUND(SUM(value)) AS value, COUNT(*) AS orders
         FROM (${ORDER_VALUES}) WHERE order_date BETWEEN ? AND ? GROUP BY month ORDER BY month`,
        start,
        end,
      ),
      categories: salesByCategory(db, start, end),
      segments: salesBySegment(db, start, end),
      topAccounts: all(
        db,
        `SELECT a.id, a.name, a.type, ROUND(SUM(v.value)) AS value, COUNT(*) AS orders FROM (${ORDER_VALUES}) v
         JOIN accounts a ON a.id = v.account_id WHERE v.order_date BETWEEN ? AND ? GROUP BY a.id ORDER BY value DESC LIMIT 8`,
        start,
        end,
      ),
      salespeople: salesPerformance(db, fy),
      tenders: {
        ...tenderStats,
        winRate: tenderStats.won + tenderStats.lost ? round2((tenderStats.won / (tenderStats.won + tenderStats.lost)) * 100) : null,
      },
      leadSources: all(
        db,
        `SELECT source, COUNT(*) AS leads, SUM(status = 'converted') AS converted,
           ROUND(100.0 * SUM(status = 'converted') / COUNT(*), 1) AS conversion
         FROM leads GROUP BY source ORDER BY leads DESC`,
      ),
      lostReasons: all(db, `SELECT lost_reason AS reason, COUNT(*) AS count, SUM(value) AS value FROM opportunities WHERE stage = 'lost' AND lost_reason IS NOT NULL GROUP BY lost_reason ORDER BY value DESC`),
      receivables: {
        buckets: [
          { label: '0–30 days', value: bucket(0, 30) },
          { label: '31–60 days', value: bucket(31, 60) },
          { label: '61–90 days', value: bucket(61, 90) },
          { label: '90+ days', value: bucket(91, 100000) },
        ],
        items: receivables.sort((a, b) => b.days - a.days).slice(0, 25),
      },
    });
  });

  const EXPORTS: Record<string, { module: Module; sql: string; columns: [string, string][] }> = {
    accounts: {
      module: 'accounts',
      sql: `SELECT a.*, e.name AS owner FROM accounts a LEFT JOIN employees e ON e.id = a.owner_id ORDER BY a.name`,
      columns: [['name', 'Customer'], ['type', 'Type'], ['zone', 'Zone'], ['gstin', 'GSTIN'], ['vendor_code', 'Vendor Code'], ['city', 'City'], ['state', 'State'], ['country', 'Country'], ['phone', 'Phone'], ['email', 'Email'], ['owner', 'Owner']],
    },
    leads: {
      module: 'leads',
      sql: `SELECT l.*, e.name AS owner FROM leads l LEFT JOIN employees e ON e.id = l.owner_id ORDER BY l.id DESC`,
      columns: [['lead_no', 'Lead No'], ['created_at', 'Created'], ['source', 'Source'], ['company_type', 'Type'], ['company_name', 'Company'], ['contact_name', 'Contact'], ['email', 'Email'], ['phone', 'Phone'], ['city', 'City'], ['status', 'Status'], ['score', 'Score'], ['owner', 'Owner'], ['message', 'Message']],
    },
    opportunities: {
      module: 'opportunities',
      sql: `SELECT o.*, a.name AS account, e.name AS owner FROM opportunities o JOIN accounts a ON a.id = o.account_id LEFT JOIN employees e ON e.id = o.owner_id ORDER BY o.id DESC`,
      columns: [['opp_no', 'Deal No'], ['title', 'Title'], ['account', 'Customer'], ['category', 'Category'], ['value', 'Value'], ['stage', 'Stage'], ['probability', 'Probability %'], ['expected_close', 'Expected Close'], ['owner', 'Owner'], ['lost_reason', 'Lost Reason']],
    },
    tenders: {
      module: 'tenders',
      sql: `SELECT t.*, e.name AS owner FROM tenders t LEFT JOIN employees e ON e.id = t.owner_id ORDER BY t.due_date DESC`,
      columns: [['tender_no', 'Tender No'], ['title', 'Title'], ['authority', 'Authority'], ['portal', 'Portal'], ['due_date', 'Due Date'], ['estimated_value', 'Estimated Value'], ['bid_value', 'Our Bid'], ['emd_amount', 'EMD'], ['emd_status', 'EMD Status'], ['status', 'Status'], ['rank', 'Rank'], ['owner', 'Owner']],
    },
    quotations: {
      module: 'quotations',
      sql: `SELECT q.*, a.name AS account FROM quotations q JOIN accounts a ON a.id = q.account_id ORDER BY q.id DESC`,
      columns: [['quote_no', 'Quote No'], ['quote_date', 'Date'], ['account', 'Customer'], ['status', 'Status'], ['currency', 'Currency'], ['taxable', 'Taxable'], ['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST'], ['total', 'Total']],
    },
    orders: {
      module: 'orders',
      sql: `SELECT o.*, a.name AS account, ROUND(o.total - o.amount_received, 2) AS balance FROM orders o JOIN accounts a ON a.id = o.account_id ORDER BY o.id DESC`,
      columns: [['order_no', 'Order No'], ['order_date', 'Date'], ['account', 'Customer'], ['po_number', 'PO Number'], ['status', 'Status'], ['inspection_agency', 'Inspection'], ['inspection_cert_no', 'IC No'], ['lr_no', 'LR No'], ['eway_bill_no', 'E-Way Bill'], ['currency', 'Currency'], ['total', 'Total'], ['amount_received', 'Received'], ['balance', 'Balance']],
    },
    welds: {
      module: 'welds',
      sql: `SELECT w.*, a.name AS account, e.name AS welder, b.batch_no, u.name AS tester FROM welds w JOIN accounts a ON a.id = w.account_id JOIN employees e ON e.id = w.welder_id LEFT JOIN batches b ON b.id = w.batch_id LEFT JOIN employees u ON u.id = w.usfd_by ORDER BY w.welded_on DESC`,
      columns: [['weld_no', 'Weld No'], ['welded_on', 'Date'], ['account', 'Customer'], ['project', 'Project'], ['section', 'Section'], ['km_post', 'KM'], ['line', 'Line'], ['rail_section', 'Rail'], ['rail_grade', 'Grade'], ['batch_no', 'Portion Lot'], ['welder', 'Welder'], ['usfd_status', 'USFD'], ['usfd_tested_on', 'Tested On'], ['tester', 'Tested By'], ['warranty_till', 'Warranty Till']],
    },
  };

  router.get('/exports/:entity.csv', (req, res) => {
    const spec = EXPORTS[String(req.params.entity)];
    if (!spec) throw notFound('Export');
    if (!may(req, spec.module)) throw forbidden();
    sendCsv(res, `${String(req.params.entity)}-${today()}.csv`, all(db, spec.sql), spec.columns);
  });

  return router;
}
