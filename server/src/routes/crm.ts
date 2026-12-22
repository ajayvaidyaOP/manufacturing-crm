import { Router } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { pickSalesOwner } from '../lib/hr.js';
import { can } from '../lib/permissions.js';
import { audit, docNumber } from '../lib/records.js';
import { assertCanEdit, idParam, queryParam, resourceRouter, type Ctx } from '../lib/resource.js';
import { addDays, daysBetween, nextWorkingDay, today } from '../lib/time.js';

/* ------------------------------ accounts ------------------------------ */

const accountSchema = z.object({
  name: f.reqText(200),
  type: f.reqOneOf(C.ACCOUNT_TYPES),
  zone: f.text(100),
  gstin: f.gstin,
  vendor_code: f.text(50),
  address: f.text(500),
  city: f.text(100),
  state: f.text(100),
  country: f.optText(100),
  phone: f.phone,
  email: f.email,
  website: f.text(200),
  rating: f.optOneOf(['A', 'B', 'C']),
  owner_id: f.id,
  notes: f.text(3000),
});

const ACCOUNT_SELECT = `
  SELECT t.*, o.name AS owner_name,
    (SELECT COUNT(*) FROM opportunities x WHERE x.account_id = t.id AND x.stage NOT IN ('won','lost')) AS open_opps,
    (SELECT COALESCE(SUM(x.total_inr), 0) FROM orders x WHERE x.account_id = t.id AND x.status != 'cancelled') AS lifetime_value
  FROM accounts t LEFT JOIN employees o ON o.id = t.owner_id`;

const assertUniqueName = (db: DB, name: string, ignoreId = 0) => {
  if (get(db, 'SELECT 1 FROM accounts WHERE lower(name) = lower(?) AND id != ?', name, ignoreId)) {
    throw conflict(`An account named "${name}" already exists`);
  }
};

/* -------------------------------- leads ------------------------------- */

export const parseInterests = (value: unknown): string[] => {
  if (Array.isArray(value)) return value as string[];
  if (typeof value !== 'string' || !value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
};

/** Transparent 0–100 score so sales know whom to call first. */
export function scoreLead(lead: Row): number {
  let score = 20;
  if (['Referral', 'Tender Portal', 'Exhibition'].includes(lead.source)) score += 20;
  else if (['Website', 'IndiaMART'].includes(lead.source)) score += 10;
  if (lead.email) score += 10;
  if (lead.phone) score += 10;
  if (lead.company_name) score += 10;
  if (parseInterests(lead.interests).length) score += 10;
  if ((lead.message?.length ?? 0) > 40) score += 10;
  if (['Indian Railways', 'DFCCIL', 'Metro Rail', 'Export Customer'].includes(lead.company_type)) score += 10;
  return Math.min(score, 100);
}

const temperature = (score: number) => (score >= 70 ? 'hot' : score >= 50 ? 'warm' : 'cold');

const leadSchema = z.object({
  source: f.reqOneOf(C.LEAD_SOURCES),
  company_type: f.text(50),
  company_name: f.text(200),
  contact_name: f.reqText(150),
  email: f.email,
  phone: f.phone,
  city: f.text(100),
  country: f.text(100),
  interests: z.array(z.string().trim().max(100)).max(20).optional(),
  message: f.text(3000),
  status: f.optOneOf(['new', 'contacted', 'qualified', 'disqualified']),
  owner_id: f.id,
  next_follow_up: f.date,
  disqualify_reason: f.text(500),
});

const LEAD_SELECT = `
  SELECT t.*, o.name AS owner_name, a.name AS account_name
  FROM leads t
  LEFT JOIN employees o ON o.id = t.owner_id
  LEFT JOIN accounts a ON a.id = t.account_id`;

const convertSchema = z.object({
  account_id: f.id,
  account: z
    .object({ name: f.reqText(200), type: f.reqOneOf(C.ACCOUNT_TYPES), city: f.text(100), state: f.text(100) })
    .optional(),
  create_opportunity: f.bool,
  title: f.text(300),
  value: f.optNum(0),
  category: f.oneOf(C.PRODUCT_CATEGORIES),
  expected_close: f.date,
});

/* ---------------------------- opportunities --------------------------- */

const oppSchema = z.object({
  title: f.reqText(300),
  account_id: f.reqId,
  contact_id: f.id,
  category: f.oneOf(C.PRODUCT_CATEGORIES),
  value: f.optNum(0),
  stage: f.optOneOf(C.OPP_STAGES),
  expected_close: f.date,
  owner_id: f.id,
  source: f.text(100),
  lost_reason: f.text(500),
  notes: f.text(3000),
});

export const OPP_SELECT = `
  SELECT t.*, a.name AS account_name, a.type AS account_type, c.name AS contact_name, o.name AS owner_name
  FROM opportunities t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN contacts c ON c.id = t.contact_id
  LEFT JOIN employees o ON o.id = t.owner_id`;

export function stagePatch(stage: (typeof C.OPP_STAGES)[number]) {
  const closed = stage === 'won' || stage === 'lost';
  return {
    stage,
    probability: C.STAGE_PROBABILITY[stage],
    stage_changed_at: new Date().toISOString(),
    closed_at: closed ? today() : null,
  };
}

/* -------------------------------- tenders ------------------------------ */

const tenderSchema = z.object({
  tender_no: f.reqText(100),
  title: f.reqText(300),
  account_id: f.id,
  authority: f.text(200),
  portal: f.optOneOf(C.TENDER_PORTALS),
  category: f.oneOf(C.PRODUCT_CATEGORIES),
  publish_date: f.date,
  due_date: f.reqDate,
  opening_date: f.date,
  estimated_value: f.num(0),
  bid_value: f.num(0),
  emd_amount: f.optNum(0),
  emd_mode: f.oneOf(C.EMD_MODES),
  emd_status: f.optOneOf(C.EMD_STATUSES),
  status: f.optOneOf(C.TENDER_STATUSES),
  rank: f.text(10),
  owner_id: f.id,
  opportunity_id: f.id,
  notes: f.text(3000),
});

const TENDER_SELECT = `
  SELECT t.*, a.name AS account_name, o.name AS owner_name
  FROM tenders t
  LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN employees o ON o.id = t.owner_id`;

export const OPEN_TENDER = `('identified','preparing')`;

export const decorateTender = (row: Row) => ({
  ...row,
  days_left: daysBetween(today(), row.due_date),
  is_open: row.status === 'identified' || row.status === 'preparing',
});

/* ------------------------------ activities ----------------------------- */

const RELATED = ['lead', 'account', 'opportunity', 'tender', 'quotation', 'order', 'ticket', 'amc'] as const;

const activitySchema = z.object({
  type: f.reqOneOf(C.ACTIVITY_TYPES),
  subject: f.reqText(300),
  notes: f.text(3000),
  due_date: f.date,
  due_time: f.text(5),
  status: f.optOneOf(['planned', 'done']),
  outcome: f.text(2000),
  related_type: f.oneOf(RELATED),
  related_id: f.id,
  owner_id: f.id,
});

export const ACTIVITY_SELECT = `
  SELECT t.*, o.name AS owner_name,
    CASE t.related_type
      WHEN 'lead' THEN (SELECT COALESCE(company_name, contact_name) FROM leads WHERE id = t.related_id)
      WHEN 'account' THEN (SELECT name FROM accounts WHERE id = t.related_id)
      WHEN 'opportunity' THEN (SELECT title FROM opportunities WHERE id = t.related_id)
      WHEN 'tender' THEN (SELECT tender_no FROM tenders WHERE id = t.related_id)
      WHEN 'quotation' THEN (SELECT quote_no FROM quotations WHERE id = t.related_id)
      WHEN 'order' THEN (SELECT order_no FROM orders WHERE id = t.related_id)
      WHEN 'ticket' THEN (SELECT ticket_no FROM tickets WHERE id = t.related_id)
      WHEN 'amc' THEN (SELECT contract_no FROM amc_contracts WHERE id = t.related_id)
    END AS related_label
  FROM activities t LEFT JOIN employees o ON o.id = t.owner_id`;

const completeSchema = z.object({
  outcome: f.text(2000),
  next_date: f.date,
  next_subject: f.text(300),
});

/* -------------------------------- router ------------------------------- */

export function crmRoutes(db: DB) {
  const router = Router();

  /* accounts */
  const accounts = Router();
  accounts.get('/:id/overview', requirePerm('accounts', 'r'), (req, res) => {
    const id = idParam(req);
    const account = get(db, `${ACCOUNT_SELECT} WHERE t.id = ?`, id);
    if (!account) throw notFound('Account');
    const role = req.user!.role;
    const when = <T>(allowed: boolean, load: () => T) => (allowed ? load() : undefined);
    res.json({
      account,
      contacts: when(can(role, 'contacts', 'r'), () =>
        all(db, 'SELECT * FROM contacts WHERE account_id = ? ORDER BY is_primary DESC, name', id)),
      opportunities: when(can(role, 'opportunities', 'r'), () =>
        all(db, `${OPP_SELECT} WHERE t.account_id = ? ORDER BY t.created_at DESC`, id)),
      quotations: when(can(role, 'quotations', 'r'), () =>
        all(db, 'SELECT id, quote_no, quote_date, status, total, currency FROM quotations WHERE account_id = ? ORDER BY id DESC', id)),
      orders: when(can(role, 'orders', 'r'), () =>
        all(db, 'SELECT id, order_no, order_date, status, total, currency, amount_received FROM orders WHERE account_id = ? ORDER BY id DESC', id)),
      tickets: when(can(role, 'tickets', 'r'), () =>
        all(db, 'SELECT id, ticket_no, title, type, status, priority, scheduled_date FROM tickets WHERE account_id = ? ORDER BY id DESC', id)),
      contracts: when(can(role, 'amc', 'r'), () =>
        all(db, 'SELECT id, contract_no, title, start_date, end_date, value, cancelled FROM amc_contracts WHERE account_id = ? ORDER BY end_date DESC', id)),
      welds: when(can(role, 'welds', 'r'), () =>
        get(db, `SELECT COUNT(*) AS total, SUM(usfd_status = 'passed') AS passed, SUM(usfd_status = 'pending') AS pending,
                 SUM(usfd_status = 'defective') AS defective FROM welds WHERE account_id = ?`, id)),
    });
  });
  accounts.use(
    resourceRouter(db, {
      module: 'accounts',
      table: 'accounts',
      entity: 'account',
      create: accountSchema,
      select: ACCOUNT_SELECT,
      search: ['t.name', 't.city', 't.gstin', 't.vendor_code', 't.zone'],
      filters: { type: 't.type', state: 't.state', rating: 't.rating', owner_id: 't.owner_id' },
      sorts: { name: 't.name', type: 't.type', city: 't.city', value: 'lifetime_value', opps: 'open_opps' },
      defaultSort: 't.name ASC',
      ownerColumn: 'owner_id',
      title: (r) => r.name,
      beforeCreate: (data) => (assertUniqueName(db, data.name), data),
      beforeUpdate: (data, existing) => (data.name && assertUniqueName(db, data.name, existing.id), data),
    }),
  );
  router.use('/accounts', accounts);

  /* contacts */
  const contactSchema = z.object({
    account_id: f.reqId,
    name: f.reqText(150),
    designation: f.text(150),
    email: f.email,
    phone: f.phone,
    is_primary: f.bool,
    notes: f.text(1000),
  });
  const onePrimary = (row: Row) => {
    if (row.is_primary) run(db, 'UPDATE contacts SET is_primary = 0 WHERE account_id = ? AND id != ?', row.account_id, row.id);
  };
  router.use(
    '/contacts',
    resourceRouter(db, {
      module: 'contacts',
      table: 'contacts',
      entity: 'contact',
      create: contactSchema,
      select: 'SELECT t.*, a.name AS account_name FROM contacts t JOIN accounts a ON a.id = t.account_id',
      search: ['t.name', 't.email', 't.phone', 'a.name', 't.designation'],
      filters: { account_id: 't.account_id' },
      sorts: { name: 't.name', account: 'a.name' },
      defaultSort: 't.name ASC',
      title: (r) => `${r.name} (${r.account_name})`,
      afterCreate: onePrimary,
      afterUpdate: onePrimary,
    }),
  );

  /* leads */
  const leads = Router();
  leads.post('/:id/convert', requirePerm('leads', 'u'), (req, res) => {
    const leadId = idParam(req);
    const lead = get(db, `${LEAD_SELECT} WHERE t.id = ?`, leadId);
    if (!lead) throw notFound('Lead');
    assertCanEdit(req.user!, lead);
    if (lead.status === 'converted') throw conflict('This lead is already converted');
    const input = convertSchema.parse(req.body ?? {});

    const result = tx(db, () => {
      let accountId = input.account_id ?? null;
      if (accountId) {
        if (!get(db, 'SELECT 1 FROM accounts WHERE id = ?', accountId)) throw badRequest('Selected account does not exist');
      } else {
        if (!input.account) throw badRequest('Choose an existing account or enter a new one');
        assertUniqueName(db, input.account.name);
        accountId = insert(db, 'accounts', {
          ...input.account,
          country: lead.country || undefined,
          email: lead.email,
          phone: lead.phone,
          owner_id: lead.owner_id ?? req.user!.employeeId,
        });
        audit(db, req.user, 'create', 'account', accountId, `${input.account.name} (from lead ${lead.lead_no})`);
      }
      const existingContact = lead.email
        ? get<{ id: number }>(db, 'SELECT id FROM contacts WHERE account_id = ? AND lower(email) = lower(?)', accountId, lead.email)
        : undefined;
      const contactId =
        existingContact?.id ??
        insert(db, 'contacts', { account_id: accountId, name: lead.contact_name, email: lead.email, phone: lead.phone, is_primary: false });

      let opportunityId: number | null = null;
      if (input.create_opportunity !== false) {
        const interests = parseInterests(lead.interests);
        opportunityId = insert(db, 'opportunities', {
          opp_no: docNumber(db, 'OPP'),
          title: input.title || interests[0] || `Enquiry from ${lead.company_name || lead.contact_name}`,
          account_id: accountId,
          contact_id: contactId,
          category: input.category ?? interests.find((i) => (C.PRODUCT_CATEGORIES as readonly string[]).includes(i)) ?? null,
          value: input.value ?? 0,
          expected_close: input.expected_close,
          owner_id: lead.owner_id ?? req.user!.employeeId,
          source: lead.source,
          notes: lead.message,
          ...stagePatch('enquiry'),
        });
        run(db, `UPDATE activities SET related_type = 'opportunity', related_id = ? WHERE related_type = 'lead' AND related_id = ? AND status = 'planned'`, opportunityId, leadId);
        audit(db, req.user, 'create', 'opportunity', opportunityId, `Converted from lead ${lead.lead_no}`);
      }
      update(db, 'leads', leadId, { status: 'converted', account_id: accountId, opportunity_id: opportunityId });
      audit(db, req.user, 'convert', 'lead', leadId, lead.lead_no);
      return { account_id: accountId, contact_id: contactId, opportunity_id: opportunityId };
    });
    res.json(result);
  });

  leads.use(
    resourceRouter(db, {
      module: 'leads',
      table: 'leads',
      entity: 'lead',
      create: leadSchema,
      select: LEAD_SELECT,
      search: ['t.company_name', 't.contact_name', 't.email', 't.phone', 't.lead_no', 't.city'],
      filters: {
        status: 't.status',
        source: 't.source',
        owner_id: 't.owner_id',
        open: () => [`t.status IN ('new','contacted','qualified')`, []],
      },
      sorts: { score: 't.score', created: 't.created_at', company: 't.company_name', follow_up: 't.next_follow_up' },
      defaultSort: 't.created_at DESC',
      ownerColumn: 'owner_id',
      title: (r) => `${r.lead_no} ${r.company_name || r.contact_name}`,
      decorate: (r) => ({ ...r, interests: parseInterests(r.interests), temperature: temperature(r.score) }),
      beforeCreate: (data) => {
        const lead = { ...data, lead_no: docNumber(db, 'LD'), interests: JSON.stringify(data.interests ?? []) };
        return { ...lead, score: scoreLead(lead) };
      },
      beforeUpdate: (data, existing) => {
        if (existing.status === 'converted' && data.status) throw conflict('A converted lead cannot change status');
        if (data.status === 'disqualified' && !(data.disqualify_reason ?? existing.disqualify_reason)) {
          throw badRequest('Add a reason for disqualifying this lead', { disqualify_reason: 'Required' });
        }
        const patch = { ...data };
        if (data.interests) patch.interests = JSON.stringify(data.interests);
        patch.score = scoreLead({ ...existing, ...patch });
        return patch;
      },
    }),
  );
  router.use('/leads', leads);

  /* opportunities */
  const opps = Router();
  opps.get('/pipeline', requirePerm('opportunities', 'r'), (req, res) => {
    const where = [`(t.stage NOT IN ('won','lost') OR t.closed_at >= ?)`];
    const params: unknown[] = [addDays(today(), -90)];
    const owner = queryParam(req, 'mine') === '1' ? (req.user!.employeeId ?? -1) : queryParam(req, 'owner_id');
    if (owner) {
      where.push('t.owner_id = ?');
      params.push(Number(owner));
    }
    const rows = all(db, `${OPP_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.value DESC`, ...params);
    res.json({
      stages: C.OPP_STAGES.map((stage) => {
        const items = rows.filter((r) => r.stage === stage);
        return { stage, items, count: items.length, value: items.reduce((s, r) => s + r.value, 0) };
      }),
    });
  });
  opps.use(
    resourceRouter(db, {
      module: 'opportunities',
      table: 'opportunities',
      entity: 'opportunity',
      create: oppSchema,
      select: OPP_SELECT,
      search: ['t.title', 't.opp_no', 'a.name'],
      filters: {
        stage: 't.stage',
        account_id: 't.account_id',
        owner_id: 't.owner_id',
        category: 't.category',
        open: () => [`t.stage NOT IN ('won','lost')`, []],
      },
      sorts: { title: 't.title', value: 't.value', close: 't.expected_close', account: 'a.name', stage: 't.probability' },
      defaultSort: 't.created_at DESC',
      ownerColumn: 'owner_id',
      title: (r) => `${r.opp_no} ${r.title}`,
      beforeCreate: (data) => ({
        ...data,
        opp_no: docNumber(db, 'OPP'),
        ...stagePatch(data.stage ?? 'enquiry'),
      }),
      beforeUpdate: (data, existing) => {
        if (!data.stage || data.stage === existing.stage) return data;
        if (data.stage === 'lost' && !(data.lost_reason ?? existing.lost_reason)) {
          throw badRequest('Tell us why this deal was lost', { lost_reason: 'Required' });
        }
        return { ...data, ...stagePatch(data.stage) };
      },
    }),
  );
  router.use('/opportunities', opps);

  /* tenders */
  router.use(
    '/tenders',
    resourceRouter(db, {
      module: 'tenders',
      table: 'tenders',
      entity: 'tender',
      create: tenderSchema,
      select: TENDER_SELECT,
      search: ['t.tender_no', 't.title', 't.authority', 'a.name'],
      filters: {
        status: 't.status',
        portal: 't.portal',
        owner_id: 't.owner_id',
        open: () => [`t.status IN ${OPEN_TENDER}`, []],
        emd_status: 't.emd_status',
      },
      sorts: { due: 't.due_date', value: 't.estimated_value', tender: 't.tender_no' },
      defaultSort: `CASE WHEN t.status IN ${OPEN_TENDER} THEN 0 ELSE 1 END, t.due_date ASC`,
      ownerColumn: 'owner_id',
      title: (r) => `${r.tender_no} ${r.title}`,
      decorate: decorateTender,
      beforeCreate: (data) => {
        if (data.emd_amount > 0 && !data.emd_status) data.emd_status = data.emd_mode === 'Exempt (MSE)' ? 'not_required' : 'to_pay';
        if (!data.authority && data.account_id) {
          data.authority = get<{ name: string }>(db, 'SELECT name FROM accounts WHERE id = ?', data.account_id)?.name;
        }
        return data;
      },
      beforeUpdate: (data, existing) => {
        // Money parked as EMD must be chased once a tender is decided.
        const decided = ['awarded', 'lost', 'cancelled'].includes(data.status ?? '') && data.status !== existing.status;
        if (decided && existing.emd_status === 'paid' && (!data.emd_status || data.emd_status === 'paid')) {
          return { ...data, emd_status: 'refund_pending' };
        }
        return data;
      },
    }),
  );

  /* activities / follow-ups */
  const activities = Router();
  activities.post('/:id/complete', requirePerm('activities', 'u'), (req, res) => {
    const id = idParam(req);
    const activity = get(db, `${ACTIVITY_SELECT} WHERE t.id = ?`, id);
    if (!activity) throw notFound('Activity');
    assertCanEdit(req.user!, activity);
    const input = completeSchema.parse(req.body ?? {});
    tx(db, () => {
      update(db, 'activities', id, { status: 'done', outcome: input.outcome, completed_at: new Date().toISOString() });
      if (input.next_date) {
        insert(db, 'activities', {
          type: activity.type === 'Note' ? 'Call' : activity.type,
          subject: input.next_subject || `Follow up: ${activity.subject}`,
          due_date: input.next_date,
          related_type: activity.related_type,
          related_id: activity.related_id,
          owner_id: activity.owner_id,
        });
      }
      if (activity.related_type === 'lead') {
        run(db, `UPDATE leads SET status = CASE WHEN status = 'new' THEN 'contacted' ELSE status END, next_follow_up = ? WHERE id = ?`, input.next_date ?? null, activity.related_id);
      }
    });
    res.json(get(db, `${ACTIVITY_SELECT} WHERE t.id = ?`, id));
  });
  activities.use(
    resourceRouter(db, {
      module: 'activities',
      table: 'activities',
      entity: 'activity',
      create: activitySchema,
      select: ACTIVITY_SELECT,
      search: ['t.subject', 't.notes'],
      filters: {
        related_type: 't.related_type',
        related_id: 't.related_id',
        status: 't.status',
        type: 't.type',
        owner_id: 't.owner_id',
        when: (value) => {
          if (value === 'overdue') return [`t.status = 'planned' AND t.due_date < ?`, [today()]];
          if (value === 'today') return [`t.status = 'planned' AND t.due_date = ?`, [today()]];
          return [`t.status = 'planned' AND (t.due_date > ? OR t.due_date IS NULL)`, [today()]];
        },
      },
      sorts: { due: 't.due_date', created: 't.created_at' },
      defaultSort: `t.status = 'done', t.due_date ASC, t.due_time ASC`,
      ownerColumn: 'owner_id',
      title: (r) => `${r.type}: ${r.subject}`,
      beforeCreate: (data) => (data.status === 'done' ? { ...data, completed_at: new Date().toISOString() } : data),
    }),
  );
  router.use('/activities', activities);

  return router;
}

/* --------------------------- website enquiries ------------------------- */

export interface EnquiryInput {
  company_type: string;
  interests: string[];
  contact_name: string;
  company_name?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  message?: string | null;
}

/** Website form → lead, owned by an available salesperson, with a follow-up due next working day. */
export function createWebsiteLead(db: DB, input: EnquiryInput) {
  return tx(db, () => {
    const owner = pickSalesOwner(db);
    const due = nextWorkingDay(today(), getSetting(db, 'policy', C.DEFAULT_POLICY).weeklyOffDays);
    const lead = {
      ...input,
      lead_no: docNumber(db, 'LD'),
      source: 'Website',
      interests: JSON.stringify(input.interests),
      owner_id: owner,
      next_follow_up: due,
    };
    const id = insert(db, 'leads', { ...lead, score: scoreLead(lead) });
    insert(db, 'activities', {
      type: 'Call',
      subject: `Call back website enquiry: ${input.company_name || input.contact_name}`,
      due_date: due,
      related_type: 'lead',
      related_id: id,
      owner_id: owner,
    });
    audit(db, null, 'create', 'lead', id, `${lead.lead_no} received from website form`);
    return { id, lead_no: lead.lead_no, owner_id: owner };
  });
}
