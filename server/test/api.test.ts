// End-to-end API tests against an in-memory database loaded with the demo data.
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { get, openDb, type DB } from '../src/db/index.js';
import { DEMO_PASSWORD, seedDemo } from '../src/db/seed.js';
import { addDays, today, weekday } from '../src/lib/time.js';

let db: DB;
let server: Server;
let base: string;
const tokens: Record<string, string> = {};

interface Options {
  as?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, { as, body, headers = {} }: Options = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(as ? { authorization: `Bearer ${tokens[as]}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const type = res.headers.get('content-type') ?? '';
  const data: any = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, type, body: data };
}

/** Asserts the status and returns the body, printing the server's message on failure. */
async function expect(status: number, method: string, path: string, options?: Options) {
  const res = await call(method, path, options);
  assert.equal(res.status, status, `${method} ${path} → ${res.status} ${JSON.stringify(res.body).slice(0, 300)}`);
  return res.body;
}

const idOf = (sql: string, ...params: unknown[]) => Number(get(db, sql, ...params)!.id);
const employee = (name: string) => idOf('SELECT id FROM employees WHERE name = ?', name);
const account = (like: string) => idOf('SELECT id FROM accounts WHERE name LIKE ?', `${like}%`);
const product = (sku: string) => idOf('SELECT id FROM products WHERE sku = ?', sku);
/** A date `n` days from today that is not a Sunday. */
const workingDate = (n: number) => (weekday(addDays(today(), n)) === 0 ? addDays(today(), n + 1) : addDays(today(), n));

before(async () => {
  db = openDb(':memory:');
  seedDemo(db);
  const config = loadConfig({ DB_FILE: ':memory:', DEMO_MODE: 'true', INTEGRATION_API_KEY: 'test-key' });
  server = createApp(db, config).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;

  for (const [role, email] of Object.entries({
    admin: 'admin@cdi.demo',
    manager: 'manager@cdi.demo',
    sales: 'sales@cdi.demo',
    engineer: 'engineer@cdi.demo',
    production: 'production@cdi.demo',
    accounts: 'accounts@cdi.demo',
    hr: 'hr@cdi.demo',
    exports: 'vikram@cdi.example',
  })) {
    const res = await call('POST', '/auth/login', { body: { email, password: DEMO_PASSWORD } });
    assert.equal(res.status, 200, `login ${email}`);
    tokens[role] = res.body.token;
  }
});

after(() => {
  server.close();
  db.close();
});

describe('access control', () => {
  it('rejects bad passwords and missing tokens', async () => {
    await expect(401, 'POST', '/auth/login', { body: { email: 'sales@cdi.demo', password: 'nope' } });
    await expect(401, 'GET', '/leads');
    await expect(401, 'GET', '/quotations/1/pdf');
  });

  it('keeps modules to the roles that need them', async () => {
    await expect(403, 'GET', '/leads', { as: 'engineer' });
    await expect(403, 'GET', '/accounts', { as: 'hr' });
    await expect(403, 'GET', '/users', { as: 'manager' });
    await expect(403, 'GET', '/exports/leads.csv', { as: 'production' });
  });

  it('lets sales reps change only their own records', async () => {
    const lead = idOf('SELECT id FROM leads WHERE owner_id = ? LIMIT 1', employee('Sneha Joshi'));
    await expect(403, 'PATCH', `/leads/${lead}`, { as: 'sales', body: { city: 'Elsewhere' } });
    await expect(200, 'PATCH', `/leads/${lead}`, { as: 'manager', body: { city: 'Pune' } });
  });
});

describe('website enquiry → lead → deal', () => {
  const enquiry = {
    company_type: 'Contractor',
    interests: ['AluminoThermit Welding Execution'],
    contact_name: 'Test Buyer',
    company_name: 'Test Infra Pvt Ltd',
    email: 'buyer@testinfra.example',
    phone: '+91 98765 43210',
    message: 'Need AT welding for a private siding, around 200 joints.',
  };

  it('creates a lead owned by an available salesperson with a follow-up', async () => {
    const res = await expect(201, 'POST', '/public/enquiry', { body: enquiry });
    const lead = get(db, 'SELECT * FROM leads WHERE lead_no = ?', res.reference)!;
    assert.equal(lead.status, 'new');
    assert.ok(lead.score >= 60);
    // Sneha is on leave today, so she must not get it.
    assert.notEqual(lead.owner_id, employee('Sneha Joshi'));
    assert.ok(get(db, `SELECT 1 FROM activities WHERE related_type = 'lead' AND related_id = ?`, lead.id));
  });

  it('validates input and silently drops bots', async () => {
    const bad = await expect(400, 'POST', '/public/enquiry', { body: { ...enquiry, email: 'nope' } });
    assert.ok(bad.details.email);
    const before = get(db, 'SELECT COUNT(*) AS n FROM leads')!.n;
    await expect(201, 'POST', '/public/enquiry', { body: { ...enquiry, website_url: 'http://spam.example' } });
    assert.equal(get(db, 'SELECT COUNT(*) AS n FROM leads')!.n, before);
  });

  it('converts a lead into an account, contact and deal', async () => {
    const lead = await expect(201, 'POST', '/leads', {
      as: 'sales',
      body: { source: 'Phone Call', contact_name: 'Ravi', company_name: 'Convert Me Rail', phone: '+91 90000 11111' },
    });
    const result = await expect(200, 'POST', `/leads/${lead.id}/convert`, {
      as: 'sales',
      body: { account: { name: 'Convert Me Rail', type: 'Contractor' }, value: '250000' },
    });
    assert.ok(result.account_id && result.contact_id && result.opportunity_id);
    const after = await expect(200, 'GET', `/leads/${lead.id}`, { as: 'sales' });
    assert.equal(after.status, 'converted');
    await expect(409, 'POST', `/leads/${lead.id}/convert`, { as: 'sales', body: { account_id: result.account_id } });
  });
});

describe('quotation → approval → order → dispatch → payment', () => {
  it('splits GST by place of supply', async () => {
    const line = { product_id: product('HFE-4'), description: 'Electrode', qty: 10, rate: 1000 };
    const local = await expect(201, 'POST', '/quotations', { as: 'sales', body: { account_id: account('Central Railway'), items: [line] } });
    assert.deepEqual([local.cgst, local.sgst, local.igst, local.total], [900, 900, 0, 11800]);
    const interstate = await expect(201, 'POST', '/quotations', { as: 'sales', body: { account_id: account('South Western'), items: [line] } });
    assert.deepEqual([interstate.cgst, interstate.igst, interstate.total], [0, 1800, 11800]);
  });

  it('holds big discounts for approval, then converts to a won order', async () => {
    const opportunity = idOf(`SELECT id FROM opportunities WHERE title LIKE 'USFD testers%'`);
    const quote = await expect(201, 'POST', '/quotations', {
      as: 'sales',
      body: {
        account_id: account('Western Railway'),
        opportunity_id: opportunity,
        items: [{ product_id: product('TMG-01'), description: 'Track gauge', qty: 2, rate: 92000, discount_percent: 15 }],
      },
    });
    assert.equal(quote.approval_status, 'pending');
    await expect(409, 'POST', `/quotations/${quote.id}/status`, { as: 'sales', body: { status: 'sent' } });
    await expect(403, 'POST', `/quotations/${quote.id}/approval`, { as: 'sales', body: { approve: true } });
    await expect(200, 'POST', `/quotations/${quote.id}/approval`, { as: 'manager', body: { approve: true } });
    await expect(200, 'POST', `/quotations/${quote.id}/status`, { as: 'sales', body: { status: 'sent' } });
    await expect(409, 'PUT', `/quotations/${quote.id}`, { as: 'sales', body: quote });

    const order = await expect(201, 'POST', `/quotations/${quote.id}/convert`, { as: 'sales', body: { po_number: 'PO-1' } });
    assert.equal(order.total, quote.total);
    assert.equal(get(db, 'SELECT stage FROM opportunities WHERE id = ?', opportunity)!.stage, 'won');
    await expect(409, 'POST', `/quotations/${quote.id}/convert`, { as: 'sales', body: {} });
  });

  it('renders a PDF', async () => {
    const res = await call('GET', '/quotations/1/pdf', { as: 'sales' });
    assert.equal(res.status, 200);
    assert.equal(res.type, 'application/pdf');
    assert.equal(res.body.subarray(0, 4).toString(), '%PDF');
    assert.ok(res.body.length > 5000);
  });

  it('will not dispatch without inspection and a cleared lot, then moves stock and money', async () => {
    const quote = await expect(201, 'POST', '/quotations', {
      as: 'sales',
      body: { account_id: account('Central Railway'), items: [{ product_id: product('ATK-60-90'), description: 'AT kit', qty: 100, rate: 3250 }] },
    });
    await expect(200, 'POST', `/quotations/${quote.id}/status`, { as: 'sales', body: { status: 'sent' } });
    const order = await expect(201, 'POST', `/quotations/${quote.id}/convert`, { as: 'sales', body: { inspection_agency: 'RDSO' } });
    const path = `/orders/${order.id}`;

    await expect(409, 'PATCH', path, { as: 'production', body: { status: 'dispatched' } });
    await expect(200, 'PATCH', path, { as: 'production', body: { status: 'ready', inspection_status: 'passed', inspection_cert_no: 'IC-1' } });
    const noLot = await expect(409, 'PATCH', path, { as: 'production', body: { status: 'dispatched' } });
    assert.match(noLot.error, /Allocate a production lot/);

    const full = await expect(200, 'GET', path, { as: 'production' });
    const lot = get(db, `SELECT * FROM batches WHERE product_id = ? AND qc_status = 'passed' AND inspection_status = 'passed'`, product('ATK-60-90'))!;
    const wrongLot = idOf(`SELECT id FROM batches WHERE product_id = ?`, product('ATK-CR100'));
    await expect(400, 'PATCH', `${path}/items/${full.items[0].id}`, { as: 'production', body: { batch_id: wrongLot } });
    await expect(200, 'PATCH', `${path}/items/${full.items[0].id}`, { as: 'production', body: { batch_id: lot.id } });
    const sent = await expect(200, 'PATCH', path, { as: 'production', body: { status: 'dispatched', lr_no: 'LR-1' } });
    assert.equal(sent.dispatched_on, today());
    assert.equal(get(db, 'SELECT qty_available FROM batches WHERE id = ?', lot.id)!.qty_available, lot.qty_available - 100);
    await expect(409, 'PATCH', path, { as: 'production', body: { status: 'ready' } });

    await expect(200, 'PATCH', path, { as: 'accounts', body: { status: 'delivered' } });
    await expect(400, 'POST', `${path}/payments`, { as: 'accounts', body: { paid_on: today(), amount: order.total + 500 } });
    const paid = await expect(201, 'POST', `${path}/payments`, { as: 'accounts', body: { paid_on: today(), amount: order.total } });
    assert.equal(paid.balance, 0);
    assert.equal(paid.status, 'closed');
  });
});

describe('production QC', () => {
  it('needs test values before QC and a certificate before inspection', async () => {
    const lot = await expect(201, 'POST', '/batches', {
      as: 'production',
      body: { product_id: product('ATK-52-90'), mfg_date: today(), qty_produced: 50, rail_section: '52 kg' },
    });
    assert.match(lot.batch_no, /^ATW-\d{4}-\d{3}$/);
    assert.equal(lot.expiry_date.slice(0, 4), String(Number(today().slice(0, 4)) + 1));
    await expect(400, 'PATCH', `/batches/${lot.id}`, { as: 'production', body: { qc_status: 'passed' } });
    await expect(200, 'PATCH', `/batches/${lot.id}`, {
      as: 'production',
      body: { hardness: 285, transverse_load: 1400, spectro_ok: true, macro_ok: true, qc_status: 'passed' },
    });
    await expect(400, 'PATCH', `/batches/${lot.id}`, { as: 'production', body: { inspection_status: 'passed' } });
    await expect(200, 'PATCH', `/batches/${lot.id}`, { as: 'production', body: { inspection_status: 'passed', inspection_cert_no: 'IC-9' } });
  });
});

describe('HR linked to field work', () => {
  const job = () => ({
    account_id: account('Maha-Metro'),
    type: 'Welding Execution',
    title: 'Weld 20 joints',
    scheduled_date: today(),
  });

  it('only assigns certified people who are at work', async () => {
    const onLeave = await expect(400, 'POST', '/tickets', { as: 'manager', body: { ...job(), assigned_to: employee('Ganesh Pawar') } });
    assert.match(onLeave.error, /leave/);
    const notCertified = await expect(400, 'POST', '/tickets', { as: 'manager', body: { ...job(), assigned_to: employee('Deepak Chavan') } });
    assert.match(notCertified.error, /certificate/);
    const ticket = await expect(201, 'POST', '/tickets', { as: 'manager', body: { ...job(), assigned_to: employee('Suresh Yadav') } });
    assert.equal(ticket.status, 'assigned');
    assert.equal(ticket.required_cert, 'AT Welder (IRS T-19)');

    const { candidates } = await expect(200, 'GET', `/tickets/candidates?type=Welding%20Execution`, { as: 'manager' });
    const byName = Object.fromEntries(candidates.map((c: any) => [c.name, c.eligible]));
    assert.equal(byName['Suresh Yadav'], true);
    assert.equal(byName['Ganesh Pawar'], false);
  });

  it('records welds only from certified welders and testers', async () => {
    const lot = get(db, `SELECT * FROM batches WHERE batch_no LIKE 'ATW-%' AND qc_status = 'passed' AND inspection_status = 'passed' AND product_id = ?`, product('ATK-60-90'))!;
    const weld = { account_id: account('Central Railway'), rail_section: '60 kg (UIC 60)', batch_id: lot.id, welded_on: today() };
    await expect(400, 'POST', '/welds', { as: 'engineer', body: { ...weld, welder_id: employee('Deepak Chavan') } });
    const created = await expect(201, 'POST', '/welds', { as: 'engineer', body: { ...weld, welder_id: employee('Suresh Yadav') } });
    assert.equal(get(db, 'SELECT qty_available FROM batches WHERE id = ?', lot.id)!.qty_available, lot.qty_available - 1);
    assert.equal(created.warranty_till.slice(0, 4), String(Number(today().slice(0, 4)) + 2));

    await expect(400, 'PATCH', `/welds/${created.id}`, { as: 'engineer', body: { usfd_status: 'passed', usfd_by: employee('Kavita Rao') } });
    const tested = await expect(200, 'PATCH', `/welds/${created.id}`, {
      as: 'engineer',
      body: { usfd_status: 'passed', usfd_by: employee('Deepak Chavan') },
    });
    assert.equal(tested.usfd_tested_on, today());
  });

  it('reports the CRM work affected when leave is approved', async () => {
    const day = workingDate(20);
    const rahul = employee('Rahul Patil');
    await expect(201, 'POST', '/activities', { as: 'sales', body: { type: 'Call', subject: 'Clashing call', due_date: day } });
    const leave = await expect(201, 'POST', '/leaves', { as: 'sales', body: { type: 'Casual', from_date: day, to_date: day } });
    assert.equal(leave.employee_id, rahul);
    await expect(409, 'POST', '/leaves', { as: 'sales', body: { type: 'Sick', from_date: day, to_date: day } });
    await expect(403, 'POST', `/leaves/${leave.id}/decide`, { as: 'sales', body: { status: 'approved' } });
    const decided = await expect(200, 'POST', `/leaves/${leave.id}/decide`, { as: 'manager', body: { status: 'approved' } });
    assert.ok(decided.conflicts.followUps.some((a: any) => a.subject === 'Clashing call'));
  });

  it('takes expenses from claim to approval to payment', async () => {
    const claim = await expect(201, 'POST', '/expenses', {
      as: 'sales',
      body: { spent_on: today(), category: 'Travel', amount: '1800', description: 'Cab to Daund' },
    });
    await expect(403, 'POST', `/expenses/${claim.id}/decide`, { as: 'sales', body: { status: 'approved' } });
    await expect(409, 'POST', `/expenses/${claim.id}/pay`, { as: 'accounts' });
    await expect(200, 'POST', `/expenses/${claim.id}/decide`, { as: 'manager', body: { status: 'approved' } });
    const paid = await expect(200, 'POST', `/expenses/${claim.id}/pay`, { as: 'accounts' });
    assert.equal(paid.status, 'paid');
  });

  it('computes incentives from orders and shows them only to the right people', async () => {
    const mine = await expect(200, 'GET', '/incentives', { as: 'sales' });
    assert.equal(mine.items.length, 1);
    const everyone = await expect(200, 'GET', '/incentives', { as: 'hr' });
    assert.ok(everyone.items.length >= 4);
    for (const row of everyone.items) if ((row.percent ?? 0) < 60) assert.equal(row.incentive, 0);
  });

  it('disables the CRM login as soon as HR marks someone inactive', async () => {
    await expect(200, 'GET', '/auth/me', { as: 'exports' });
    await expect(200, 'PATCH', `/employees/${employee('Vikram Singh')}`, { as: 'hr', body: { status: 'inactive' } });
    await expect(401, 'GET', '/auth/me', { as: 'exports' });
    await expect(401, 'POST', '/auth/login', { body: { email: 'vikram@cdi.example', password: DEMO_PASSWORD } });
  });
});

describe('tenders', () => {
  it('flags the EMD for refund once a tender is lost', async () => {
    const tender = idOf(`SELECT id FROM tenders WHERE tender_no = 'DEMO-SWR-USFD-44'`);
    const updated = await expect(200, 'PATCH', `/tenders/${tender}`, { as: 'sales', body: { status: 'lost' } });
    assert.equal(updated.emd_status, 'refund_pending');
  });
});

describe('external HR integration', () => {
  const key = { 'x-api-key': 'test-key' };

  it('needs the API key', async () => {
    await expect(401, 'GET', '/integrations/hr/employees');
    await expect(401, 'GET', '/integrations/hr/employees', { headers: { 'x-api-key': 'wrong' } });
  });

  it('syncs employees and leave, and exposes payroll inputs', async () => {
    const result = await expect(200, 'PUT', '/integrations/hr/employees', {
      headers: key,
      body: [{ emp_code: 'CDI-099', name: 'New Joiner', department: 'Production', manager_emp_code: 'CDI-011' }],
    });
    assert.deepEqual([result.created, result.updated], [1, 0]);
    const synced = await expect(200, 'POST', '/integrations/hr/leaves', {
      headers: key,
      body: [{ emp_code: 'CDI-099', type: 'Casual', from_date: workingDate(3), to_date: workingDate(3) }],
    });
    assert.equal(synced.created, 1);
    const payroll = await expect(200, 'GET', '/integrations/hr/payroll', { headers: key });
    assert.ok(payroll.items.length > 0);
  });
});
