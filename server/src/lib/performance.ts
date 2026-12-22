import { all, getSetting, type DB, type Row } from '../db/index.js';
import { DEFAULT_POLICY } from './constants.js';
import { round2 } from './gst.js';
import { financialYear, fyRange, today } from './time.js';

/**
 * Sales achievement per employee for a financial year, ex-GST and in INR.
 * Incentive = achieved × incentive% once achievement crosses the policy threshold.
 */
export function salesPerformance(db: DB, fy = financialYear(today())): Row[] {
  const { start, end } = fyRange(fy);
  const { incentiveThresholdPercent } = getSetting(db, 'policy', DEFAULT_POLICY);
  return all(
    db,
    `SELECT e.id AS employee_id, e.emp_code, e.name, e.designation, e.department, e.status,
       e.annual_target AS target, e.incentive_percent,
       COUNT(x.id) AS orders, COALESCE(SUM(x.value_inr), 0) AS achieved,
       (SELECT COALESCE(SUM(amount), 0) FROM expenses c WHERE c.employee_id = e.id AND c.status = 'approved') AS reimbursable
     FROM employees e
     LEFT JOIN (
       SELECT o.id, o.owner_id,
         (SELECT COALESCE(SUM(i.amount), 0) FROM order_items i WHERE i.order_id = o.id) * o.exchange_rate AS value_inr
       FROM orders o WHERE o.status != 'cancelled' AND o.order_date BETWEEN ? AND ?
     ) x ON x.owner_id = e.id
     GROUP BY e.id
     HAVING e.annual_target > 0 OR COUNT(x.id) > 0
     ORDER BY achieved DESC, e.name`,
    start,
    end,
  ).map((r) => {
    const percent = r.target > 0 ? round2((r.achieved / r.target) * 100) : null;
    const eligible = percent !== null && percent >= incentiveThresholdPercent;
    return {
      ...r,
      achieved: round2(r.achieved),
      percent,
      incentive: eligible ? round2((r.achieved * r.incentive_percent) / 100) : 0,
    };
  });
}
