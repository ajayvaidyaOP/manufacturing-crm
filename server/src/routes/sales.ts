import { Router } from 'express';
import { z } from 'zod';
import { all, get, getSetting, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { requirePerm } from '../lib/auth.js';
import * as C from '../lib/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import * as f from '../lib/fields.js';
import { computeTotals, round2 } from '../lib/gst.js';
import { quotationPdf } from '../lib/pdf.js';
import { can } from '../lib/permissions.js';
import { audit, docNumber } from '../lib/records.js';
import { assertCanEdit, idParam, listRows, type Ctx } from '../lib/resource.js';
import { addDays, today } from '../lib/time.js';
import { stagePatch } from './crm.js';

const itemSchema = z.object({
  product_id: f.id,
  description: f.reqText(500),
  hsn_code: f.text(20),
  unit: f.text(20),
  qty: f.reqNum(0.001),
  rate: f.reqNum(0),
  discount_percent: f.optNum(0, 100),
  gst_rate: f.optNum(0, 100),
});

const quoteSchema = z.object({
  account_id: f.reqId,
  contact_id: f.id,
  opportunity_id: f.id,
  subject: f.text(300),
  quote_date: f.optDate,
  valid_till: f.date,
  place_of_supply: f.text(100),
  is_export: f.bool,
  currency: f.optOneOf(C.CURRENCIES),
  exchange_rate: f.optNum(0.0001),
  freight: f.optNum(0),
  payment_terms: f.text(1000),
  delivery_terms: f.text(1000),
  notes: f.text(3000),
  owner_id: f.id,
  items: z.array(itemSchema, 'Add at least one item').min(1, 'Add at least one item').max(100),
});

export const QUOTE_SELECT = `
  SELECT t.*, a.name AS account_name, o.name AS owner_name, op.title AS opportunity_title,
    (SELECT id FROM orders x WHERE x.quotation_id = t.id) AS order_id
  FROM quotations t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN employees o ON o.id = t.owner_id
  LEFT JOIN opportunities op ON op.id = t.opportunity_id`;

export const ORDER_SELECT = `
  SELECT t.*, a.name AS account_name, o.name AS owner_name, q.quote_no,
    ROUND(t.total - t.amount_received, 2) AS balance
  FROM orders t
  JOIN accounts a ON a.id = t.account_id
  LEFT JOIN employees o ON o.id = t.owner_id
  LEFT JOIN quotations q ON q.id = t.quotation_id`;

const convertSchema = z.object({
  po_number: f.text(100),
  po_date: f.date,
  delivery_due: f.date,
  inspection_agency: f.optOneOf(C.INSPECTION_AGENCIES),
});

const orderPatchSchema = z.object({
  status: f.optOneOf(C.ORDER_STATUSES),
  inspection_agency: f.optOneOf(C.INSPECTION_AGENCIES),
  inspection_status: f.optOneOf(['pending', 'passed', 'rejected', 'not_required']),
  inspection_cert_no: f.text(100),
  transporter: f.text(150),
  lr_no: f.text(100),
  eway_bill_no: f.text(50),
  po_number: f.text(100),
  po_date: f.date,
  delivery_due: f.date,
  notes: f.text(3000),
});

const paymentSchema = z.object({
  paid_on: f.reqDate,
  amount: f.reqNum(0.01),
  mode: f.optOneOf(['NEFT/RTGS', 'Cheque', 'LC', 'Wire (SWIFT)', 'UPI', 'Cash']),
  reference: f.text(150),
});

const FLOW = ['confirmed', 'in_production', 'inspection', 'ready', 'dispatched', 'delivered', 'closed'];
const DISPATCH = FLOW.indexOf('dispatched');

export function salesRoutes(db: DB, assetsDir: string) {
  const router = Router();
  const quotes = Router();
  const orders = Router();

  const findQuote = (id: number) => {
    const q = get(db, `${QUOTE_SELECT} WHERE t.id = ?`, id);
    if (!q) throw notFound('Quotation');
    return q;
  };
  const quoteItems = (id: number) =>
    all(db, 'SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY position', id);

  const fullQuote = (id: number) => {
    const quote = findQuote(id);
    return {
      ...quote,
      items: quoteItems(id),
      account: get(db, 'SELECT * FROM accounts WHERE id = ?', quote.account_id),
      contact: quote.contact_id ? get(db, 'SELECT * FROM contacts WHERE id = ?', quote.contact_id) : null,
    };
  };

  /** Validates references, computes GST and decides whether discount approval is needed. */
  function prepareQuote(input: z.infer<typeof quoteSchema>, ctx: Pick<Ctx, 'user'>) {
    const company = getSetting(db, 'company', C.DEFAULT_COMPANY);
    const policy = getSetting(db, 'policy', C.DEFAULT_POLICY);
    const account = get(db, 'SELECT * FROM accounts WHERE id = ?', input.account_id);
    if (!account) throw badRequest('Choose a customer', { account_id: 'Required' });
    if (input.contact_id && !get(db, 'SELECT 1 FROM contacts WHERE id = ? AND account_id = ?', input.contact_id, account.id)) {
      throw badRequest('Contact does not belong to this customer', { contact_id: 'Invalid' });
    }
    if (input.opportunity_id && !get(db, 'SELECT 1 FROM opportunities WHERE id = ? AND account_id = ?', input.opportunity_id, account.id)) {
      throw badRequest('Deal does not belong to this customer', { opportunity_id: 'Invalid' });
    }

    const isExport = input.is_export ?? (account.country ?? 'India') !== 'India';
    const currency = input.currency ?? 'INR';
    if (currency !== 'INR' && !input.exchange_rate) {
      throw badRequest('Enter the exchange rate to INR', { exchange_rate: 'Required' });
    }
    const placeOfSupply = isExport ? account.country : input.place_of_supply || account.state || company.state;
    const totals = computeTotals(input.items, {
      companyState: company.state,
      placeOfSupply,
      isExport,
      freight: input.freight ?? 0,
    });

    const maxDiscount = Math.max(0, ...input.items.map((i) => i.discount_percent ?? 0));
    const needsApproval = maxDiscount > policy.maxDiscountPercent;
    const approver = can(ctx.user.role, 'quotations', 'a');
    const { lineAmounts, ...money } = totals;
    const { items, ...header } = input;
    const quoteDate = input.quote_date ?? today();

    return {
      header: {
        ...header,
        ...money,
        quote_date: quoteDate,
        valid_till: input.valid_till ?? addDays(quoteDate, 30),
        is_export: isExport,
        currency,
        exchange_rate: currency === 'INR' ? 1 : input.exchange_rate,
        place_of_supply: placeOfSupply,
        approval_status: !needsApproval ? 'not_required' : approver ? 'approved' : 'pending',
        approved_by: needsApproval && approver ? ctx.user.id : null,
        owner_id: input.owner_id ?? account.owner_id ?? ctx.user.employeeId,
      },
      lines: items.map((item, i) => ({
        ...item,
        position: i + 1,
        discount_percent: item.discount_percent ?? 0,
        gst_rate: isExport ? 0 : (item.gst_rate ?? 18),
        amount: lineAmounts[i],
      })),
    };
  }

  const writeLines = (quoteId: number, lines: Row[]) => {
    run(db, 'DELETE FROM quotation_items WHERE quotation_id = ?', quoteId);
    for (const line of lines) insert(db, 'quotation_items', { ...line, quotation_id: quoteId });
  };

  const linkDeal = (opportunityId: number | null | undefined, inrValue: number) => {
    if (!opportunityId) return;
    const opp = get(db, 'SELECT stage, value FROM opportunities WHERE id = ?', opportunityId);
    if (!opp) return;
    const patch: Row = ['enquiry', 'technical'].includes(opp.stage) ? stagePatch('quotation') : {};
    if (!opp.value) patch.value = round2(inrValue);
    update(db, 'opportunities', opportunityId, patch);
  };

  /* quotations */
  quotes.get('/', requirePerm('quotations', 'r'), (req, res) => {
    res.json(
      listRows({ db, req, user: req.user! }, {
        select: QUOTE_SELECT,
        search: ['t.quote_no', 't.subject', 'a.name'],
        filters: { status: 't.status', account_id: 't.account_id', approval_status: 't.approval_status' },
        sorts: { date: 't.quote_date', total: 't.total', account: 'a.name', number: 't.quote_no' },
        defaultSort: 't.quote_date DESC',
        ownerColumn: 'owner_id',
      }),
    );
  });

  quotes.get('/:id', requirePerm('quotations', 'r'), (req, res) => res.json(fullQuote(idParam(req))));

  quotes.post('/', requirePerm('quotations', 'c'), (req, res) => {
    const input = quoteSchema.parse(req.body ?? {});
    const id = tx(db, () => {
      const { header, lines } = prepareQuote(input, { user: req.user! });
      const quoteId = insert(db, 'quotations', { ...header, quote_no: docNumber(db, 'QT', header.quote_date), status: 'draft' });
      writeLines(quoteId, lines);
      linkDeal(header.opportunity_id, header.taxable * (header.exchange_rate ?? 1));
      audit(db, req.user, 'create', 'quotation', quoteId, findQuote(quoteId).quote_no);
      return quoteId;
    });
    res.status(201).json(fullQuote(id));
  });

  quotes.put('/:id', requirePerm('quotations', 'u'), (req, res) => {
    const id = idParam(req);
    const existing = findQuote(id);
    assertCanEdit(req.user!, existing);
    if (existing.status !== 'draft') throw conflict('Only draft quotations can be edited. Use "Revise" for sent quotes.');
    const input = quoteSchema.parse(req.body ?? {});
    tx(db, () => {
      const { header, lines } = prepareQuote({ ...input, owner_id: input.owner_id ?? existing.owner_id }, { user: req.user! });
      update(db, 'quotations', id, header);
      writeLines(id, lines);
      linkDeal(header.opportunity_id, header.taxable * (header.exchange_rate ?? 1));
      audit(db, req.user, 'update', 'quotation', id, existing.quote_no);
    });
    res.json(fullQuote(id));
  });

  quotes.post('/:id/status', requirePerm('quotations', 'u'), (req, res) => {
    const id = idParam(req);
    const quote = findQuote(id);
    assertCanEdit(req.user!, quote);
    const { status } = z.object({ status: z.enum(['sent', 'accepted', 'rejected']) }).parse(req.body ?? {});
    const allowed: Record<string, string[]> = { draft: ['sent', 'rejected'], sent: ['accepted', 'rejected'] };
    if (!allowed[quote.status]?.includes(status)) throw conflict(`A ${quote.status} quotation cannot be marked ${status}`);
    if (status !== 'rejected' && ['pending', 'rejected'].includes(quote.approval_status)) {
      throw conflict('This quotation needs manager approval for its discount first');
    }
    tx(db, () => {
      update(db, 'quotations', id, { status });
      audit(db, req.user, status, 'quotation', id, quote.quote_no);
    });
    res.json(fullQuote(id));
  });

  quotes.post('/:id/approval', requirePerm('quotations', 'a'), (req, res) => {
    const id = idParam(req);
    const quote = findQuote(id);
    const { approve } = z.object({ approve: z.boolean() }).parse(req.body ?? {});
    if (quote.approval_status !== 'pending') throw conflict('There is no pending approval on this quotation');
    tx(db, () => {
      update(db, 'quotations', id, { approval_status: approve ? 'approved' : 'rejected', approved_by: req.user!.id });
      audit(db, req.user, approve ? 'approve' : 'reject', 'quotation', id, quote.quote_no);
    });
    res.json(fullQuote(id));
  });

  quotes.post('/:id/revise', requirePerm('quotations', 'c'), (req, res) => {
    const id = idParam(req);
    const quote = findQuote(id);
    assertCanEdit(req.user!, quote);
    if (quote.status === 'accepted' || quote.status === 'revised') throw conflict(`An ${quote.status} quotation cannot be revised`);
    const newId = tx(db, () => {
      const revision = quote.revision + 1;
      const base = String(quote.quote_no).replace(/-R\d+$/, '');
      const source = get(db, 'SELECT * FROM quotations WHERE id = ?', id)!;
      const { id: _id, created_at: _c, updated_at: _u, ...copy } = source;
      const revisedId = insert(db, 'quotations', {
        ...copy,
        quote_no: `${base}-R${revision}`,
        revision,
        parent_id: id,
        status: 'draft',
        quote_date: today(),
        valid_till: addDays(today(), 30),
        approval_status: copy.approval_status === 'not_required' ? 'not_required' : 'pending',
        approved_by: null,
      });
      for (const { id: _i, quotation_id: _q, ...line } of quoteItems(id)) insert(db, 'quotation_items', { ...line, quotation_id: revisedId });
      update(db, 'quotations', id, { status: 'revised' });
      audit(db, req.user, 'revise', 'quotation', revisedId, `${base}-R${revision}`);
      return revisedId;
    });
    res.status(201).json(fullQuote(newId));
  });

  quotes.post('/:id/convert', requirePerm('orders', 'c'), (req, res) => {
    const id = idParam(req);
    const quote = findQuote(id);
    assertCanEdit(req.user!, quote);
    const input = convertSchema.parse(req.body ?? {});
    if (!['sent', 'accepted'].includes(quote.status)) throw conflict('Send the quotation before converting it to an order');
    if (quote.order_id) throw conflict('An order already exists for this quotation');
    const agency = input.inspection_agency ?? 'none';

    const orderId = tx(db, () => {
      const orderId = insert(db, 'orders', {
        order_no: docNumber(db, 'SO'),
        quotation_id: id,
        account_id: quote.account_id,
        opportunity_id: quote.opportunity_id,
        po_number: input.po_number,
        po_date: input.po_date,
        order_date: today(),
        delivery_due: input.delivery_due,
        inspection_agency: agency,
        inspection_status: agency === 'none' ? 'not_required' : 'pending',
        currency: quote.currency,
        exchange_rate: quote.exchange_rate,
        total: quote.total,
        total_inr: round2(quote.total * quote.exchange_rate),
        owner_id: quote.owner_id,
      });
      for (const l of quoteItems(id)) {
        insert(db, 'order_items', {
          order_id: orderId,
          position: l.position,
          product_id: l.product_id,
          description: l.description,
          unit: l.unit,
          qty: l.qty,
          rate: l.rate,
          discount_percent: l.discount_percent,
          gst_rate: l.gst_rate,
          amount: l.amount,
        });
      }
      update(db, 'quotations', id, { status: 'accepted' });
      if (quote.opportunity_id) {
        update(db, 'opportunities', quote.opportunity_id, { ...stagePatch('won'), value: round2(quote.taxable * quote.exchange_rate) });
      }
      audit(db, req.user, 'create', 'order', orderId, `From ${quote.quote_no}`);
      return orderId;
    });
    res.status(201).json(get(db, `${ORDER_SELECT} WHERE t.id = ?`, orderId));
  });

  quotes.get('/:id/pdf', requirePerm('quotations', 'r'), (req, res) => {
    const quote = fullQuote(idParam(req));
    quotationPdf(res, quote, getSetting(db, 'company', C.DEFAULT_COMPANY), assetsDir);
  });

  /* orders */
  const findOrder = (id: number) => {
    const order = get(db, `${ORDER_SELECT} WHERE t.id = ?`, id);
    if (!order) throw notFound('Order');
    return order;
  };
  const orderItems = (id: number) =>
    all(
      db,
      `SELECT i.*, p.batch_tracked, p.is_service, p.sku, p.stock_qty, b.batch_no
       FROM order_items i LEFT JOIN products p ON p.id = i.product_id LEFT JOIN batches b ON b.id = i.batch_id
       WHERE i.order_id = ? ORDER BY i.position`,
      id,
    );
  const fullOrder = (id: number) => ({
    ...findOrder(id),
    items: orderItems(id),
    payments: all(db, 'SELECT * FROM payments WHERE order_id = ? ORDER BY paid_on, id', id),
    history: all(db, `SELECT user_name, action, summary, created_at FROM audit_log WHERE entity = 'order' AND entity_id = ? ORDER BY id DESC LIMIT 30`, id),
  });

  orders.get('/', requirePerm('orders', 'r'), (req, res) => {
    res.json(
      listRows({ db, req, user: req.user! }, {
        select: ORDER_SELECT,
        search: ['t.order_no', 't.po_number', 'a.name', 't.lr_no'],
        filters: {
          status: 't.status',
          account_id: 't.account_id',
          open: () => [`t.status NOT IN ('delivered','closed','cancelled')`, []],
          due: () => [`t.status != 'cancelled' AND t.total - t.amount_received > 0.5`, []],
        },
        sorts: { date: 't.order_date', total: 't.total_inr', account: 'a.name', delivery: 't.delivery_due' },
        defaultSort: 't.order_date DESC',
        ownerColumn: 'owner_id',
      }),
    );
  });

  orders.get('/:id', requirePerm('orders', 'r'), (req, res) => res.json(fullOrder(idParam(req))));

  orders.patch('/:id', requirePerm('orders', 'u'), (req, res) => {
    const id = idParam(req);
    const order = findOrder(id);
    const patch: Row = orderPatchSchema.parse(req.body ?? {});
    if (order.status === 'cancelled' || order.status === 'closed') {
      throw conflict(`This order is ${order.status} and can no longer change`);
    }
    if (patch.inspection_agency !== undefined && patch.inspection_agency !== order.inspection_agency) {
      if (FLOW.indexOf(order.status) >= DISPATCH) throw conflict('Inspection agency cannot change after dispatch');
      patch.inspection_status = patch.inspection_agency === 'none' ? 'not_required' : 'pending';
    }

    tx(db, () => {
      const target = patch.status;
      if (target && target !== order.status) {
        const from = FLOW.indexOf(order.status);
        const to = FLOW.indexOf(target);
        if (target === 'cancelled') {
          if (from >= DISPATCH) throw conflict('Dispatched orders cannot be cancelled');
        } else {
          if (to < from && from >= DISPATCH) throw conflict('Dispatched orders cannot move back');
          if (to > DISPATCH && from < DISPATCH) throw conflict('Mark the order dispatched first');
          if (target === 'closed' && order.status !== 'delivered') throw conflict('Only delivered orders can be closed');
        }
        if (target === 'dispatched') {
          dispatch({ ...order, ...patch });
          patch.dispatched_on = today();
        }
        if (target === 'delivered') patch.delivered_on = today();
      }
      update(db, 'orders', id, patch);
      const summary = target && target !== order.status ? `${order.status} → ${target}` : `Updated ${Object.keys(patch).join(', ')}`;
      audit(db, req.user, 'update', 'order', id, summary);
    });
    res.json(fullOrder(id));
  });

  /** Hard gates before goods leave the plant, then stock comes off the right lots. */
  function dispatch(order: Row) {
    if (order.inspection_agency !== 'none' && order.inspection_status !== 'passed') {
      throw conflict(`${order.inspection_agency} inspection must be marked passed before dispatch`);
    }
    const date = today();
    for (const item of orderItems(order.id)) {
      if (!item.product_id || item.is_service) continue;
      if (item.batch_tracked) {
        if (!item.batch_id) throw conflict(`Allocate a production lot to "${item.description}" before dispatch`);
        const batch = get(db, 'SELECT * FROM batches WHERE id = ?', item.batch_id)!;
        if (batch.qc_status !== 'passed') throw conflict(`Lot ${batch.batch_no} has not passed QC`);
        if (order.inspection_agency === 'RDSO' && batch.inspection_status !== 'passed') {
          throw conflict(`Lot ${batch.batch_no} is awaiting RDSO lot inspection`);
        }
        if (batch.expiry_date && batch.expiry_date < date) throw conflict(`Lot ${batch.batch_no} has expired`);
        if (batch.qty_available < item.qty) throw conflict(`Lot ${batch.batch_no} has only ${batch.qty_available} left`);
        run(db, 'UPDATE batches SET qty_available = qty_available - ? WHERE id = ?', item.qty, batch.id);
      } else {
        const product = get(db, 'SELECT name, stock_qty FROM products WHERE id = ?', item.product_id)!;
        if (product.stock_qty < item.qty) throw conflict(`Not enough stock of ${product.name} (only ${product.stock_qty})`);
        run(db, 'UPDATE products SET stock_qty = stock_qty - ? WHERE id = ?', item.qty, item.product_id);
      }
    }
  }

  orders.patch('/:id/items/:itemId', requirePerm('orders', 'u'), (req, res) => {
    const id = idParam(req);
    const order = findOrder(id);
    if (FLOW.indexOf(order.status) >= DISPATCH || order.status === 'cancelled') throw conflict('Lots cannot change after dispatch');
    const item = get(db, 'SELECT * FROM order_items WHERE id = ? AND order_id = ?', idParam(req, 'itemId'), id);
    if (!item) throw notFound('Order item');
    const { batch_id } = z.object({ batch_id: f.id }).parse(req.body ?? {});
    if (batch_id) {
      const batch = get(db, 'SELECT * FROM batches WHERE id = ?', batch_id);
      if (!batch || batch.product_id !== item.product_id) throw badRequest('That lot is for a different product');
      if (batch.qc_status !== 'passed') throw badRequest(`Lot ${batch.batch_no} has not passed QC`);
    }
    update(db, 'order_items', item.id, { batch_id: batch_id ?? null }, false);
    res.json(fullOrder(id));
  });

  const refreshReceived = (orderId: number) => {
    const { paid } = get<{ paid: number }>(db, 'SELECT COALESCE(SUM(amount), 0) AS paid FROM payments WHERE order_id = ?', orderId)!;
    update(db, 'orders', orderId, { amount_received: round2(paid) });
  };

  orders.post('/:id/payments', requirePerm('payments', 'c'), (req, res) => {
    const id = idParam(req);
    const order = findOrder(id);
    if (order.status === 'cancelled') throw conflict('Order is cancelled');
    const payment = paymentSchema.parse(req.body ?? {});
    if (payment.amount > order.balance + 1) {
      throw badRequest(`Amount exceeds the balance of ${order.balance}`, { amount: 'Too high' });
    }
    tx(db, () => {
      insert(db, 'payments', { ...payment, order_id: id });
      refreshReceived(id);
      const after = findOrder(id);
      if (after.status === 'delivered' && after.balance <= 0.5) update(db, 'orders', id, { status: 'closed' });
      audit(db, req.user, 'payment', 'order', id, `Received ${order.currency} ${payment.amount}`);
    });
    res.status(201).json(fullOrder(id));
  });

  orders.delete('/:id/payments/:paymentId', requirePerm('payments', 'd'), (req, res) => {
    const id = idParam(req);
    const order = findOrder(id);
    const payment = get(db, 'SELECT * FROM payments WHERE id = ? AND order_id = ?', idParam(req, 'paymentId'), id);
    if (!payment) throw notFound('Payment');
    if (order.status === 'closed' && req.user!.role !== 'admin') throw forbidden('Only an admin can reopen a closed order');
    tx(db, () => {
      run(db, 'DELETE FROM payments WHERE id = ?', payment.id);
      refreshReceived(id);
      if (order.status === 'closed') update(db, 'orders', id, { status: 'delivered' });
      audit(db, req.user, 'delete', 'order', id, `Removed payment of ${payment.amount}`);
    });
    res.json(fullOrder(id));
  });

  router.use('/quotations', quotes);
  router.use('/orders', orders);
  return router;
}
