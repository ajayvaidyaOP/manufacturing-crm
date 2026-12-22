import { Router } from 'express';
import { all, getSetting, type DB } from '../db/index.js';
import * as C from '../lib/constants.js';
import { can, ROLES } from '../lib/permissions.js';
import { queryParam } from '../lib/resource.js';
import { financialYear, today } from '../lib/time.js';
import { availableStockSql } from './ops.js';

export function metaRoutes(db: DB) {
  const router = Router();

  router.get('/meta', (_req, res) => {
    const company = getSetting(db, 'company', C.DEFAULT_COMPANY);
    res.json({
      today: today(),
      fy: financialYear(today()),
      company: { name: company.name, state: company.state },
      policy: getSetting(db, 'policy', C.DEFAULT_POLICY),
      roles: ROLES,
      productCategories: C.PRODUCT_CATEGORIES,
      serviceInterests: C.SERVICE_INTERESTS,
      accountTypes: C.ACCOUNT_TYPES,
      leadSources: C.LEAD_SOURCES,
      leadStatuses: C.LEAD_STATUSES,
      oppStages: C.OPP_STAGES,
      tenderPortals: C.TENDER_PORTALS,
      tenderStatuses: C.TENDER_STATUSES,
      emdModes: C.EMD_MODES,
      emdStatuses: C.EMD_STATUSES,
      orderStatuses: C.ORDER_STATUSES,
      inspectionAgencies: C.INSPECTION_AGENCIES,
      ticketTypes: C.TICKET_TYPES,
      ticketPriorities: C.TICKET_PRIORITIES,
      ticketStatuses: C.TICKET_STATUSES,
      ticketCert: C.TICKET_CERT,
      railSections: C.RAIL_SECTIONS,
      railGrades: C.RAIL_GRADES,
      weldTypes: C.WELD_TYPES,
      usfdStatuses: C.USFD_STATUSES,
      jointStatuses: C.JOINT_STATUSES,
      activityTypes: C.ACTIVITY_TYPES,
      departments: C.DEPARTMENTS,
      employeeStatuses: C.EMPLOYEE_STATUSES,
      leaveTypes: C.LEAVE_TYPES,
      certTypes: C.CERT_TYPES,
      expenseCategories: C.EXPENSE_CATEGORIES,
      states: C.INDIAN_STATES,
      currencies: C.CURRENCIES,
    });
  });

  // Lightweight id/name lists for dropdowns. Names are visible to every signed-in user;
  // the full records stay behind module permissions.
  router.get('/lookups/:kind', (req, res) => {
    const accountId = Number(queryParam(req, 'account_id')) || null;
    switch (req.params.kind) {
      case 'employees':
        res.json(all(db, `SELECT id, name, department, designation FROM employees WHERE status != 'inactive' ORDER BY name`));
        return;
      case 'accounts':
        res.json(all(db, 'SELECT id, name, type, state, country, owner_id FROM accounts ORDER BY name'));
        return;
      case 'contacts':
        res.json(all(db, 'SELECT id, name, designation, account_id FROM contacts WHERE (?1 IS NULL OR account_id = ?1) ORDER BY is_primary DESC, name', accountId));
        return;
      case 'opportunities':
        res.json(all(db, `SELECT id, opp_no, title, account_id, stage FROM opportunities WHERE (?1 IS NULL OR account_id = ?1) AND stage != 'lost' ORDER BY id DESC`, accountId));
        return;
      case 'orders':
        res.json(all(db, `SELECT id, order_no, account_id FROM orders WHERE (?1 IS NULL OR account_id = ?1) AND status != 'cancelled' ORDER BY id DESC`, accountId));
        return;
      case 'contracts':
        res.json(all(db, 'SELECT id, contract_no, title, account_id FROM amc_contracts WHERE (?1 IS NULL OR account_id = ?1) AND cancelled = 0 ORDER BY id DESC', accountId));
        return;
      case 'products': {
        const price = can(req.user!.role, 'products', 'r');
        res.json(
          all(
            db,
            `SELECT t.id, t.sku, t.name, t.category, t.unit, t.hsn_code, t.batch_tracked, t.is_service, t.image,
               ${price ? 't.price, t.gst_rate,' : ''} ${availableStockSql()} AS available
             FROM products t WHERE t.active = 1 ORDER BY t.category, t.name`,
          ),
        );
        return;
      }
      default:
        res.status(404).json({ error: 'Unknown lookup' });
    }
  });

  return router;
}
