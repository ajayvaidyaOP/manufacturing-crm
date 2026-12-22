// The CRM ↔ HR link: who is available and who is certified for a job.
import { all, get, type DB } from '../db/index.js';
import { today } from './time.js';

export function leaveOn(db: DB, employeeId: number, date: string) {
  return get<{ type: string; from_date: string; to_date: string }>(
    db,
    `SELECT type, from_date, to_date FROM leaves
     WHERE employee_id = ? AND status = 'approved' AND from_date <= ? AND to_date >= ? LIMIT 1`,
    employeeId,
    date,
    date,
  );
}

export function validCert(db: DB, employeeId: number, type: string, date: string) {
  return get<{ id: number; certificate_no: string | null; valid_till: string | null }>(
    db,
    `SELECT id, certificate_no, valid_till FROM certifications
     WHERE employee_id = ? AND type = ?
       AND (issued_on IS NULL OR issued_on <= ?) AND (valid_till IS NULL OR valid_till >= ?)
     ORDER BY valid_till DESC LIMIT 1`,
    employeeId,
    type,
    date,
    date,
  );
}

/** Reasons an employee should not be given a job on `date` (empty = good to go). */
export function assignmentIssues(db: DB, employeeId: number, date: string, requiredCert?: string | null): string[] {
  const employee = get<{ name: string; status: string }>(db, 'SELECT name, status FROM employees WHERE id = ?', employeeId);
  if (!employee) return ['Employee not found'];
  const issues: string[] = [];
  if (employee.status === 'inactive') issues.push(`${employee.name} is no longer active`);
  const leave = leaveOn(db, employeeId, date);
  if (leave) issues.push(`${employee.name} is on approved ${leave.type} leave on ${date}`);
  if (requiredCert && !validCert(db, employeeId, requiredCert, date)) {
    issues.push(`${employee.name} does not hold a valid "${requiredCert}" certificate on ${date}`);
  }
  return issues;
}

/** Field staff ranked for a job: eligible first, then lightest open workload. */
export function fieldCandidates(db: DB, date: string, requiredCert?: string | null) {
  const staff = all<{ id: number; name: string; designation: string | null; location: string | null; open_jobs: number }>(
    db,
    `SELECT e.id, e.name, e.designation, e.location,
       (SELECT COUNT(*) FROM tickets t WHERE t.assigned_to = e.id AND t.status IN ('assigned','in_progress','on_hold')) AS open_jobs
     FROM employees e
     WHERE e.status != 'inactive' AND (e.department = 'Service & Welding'
       OR e.id IN (SELECT employee_id FROM certifications WHERE type = ?))
     ORDER BY e.name`,
    requiredCert ?? '',
  );
  return staff
    .map((s) => {
      const issues = assignmentIssues(db, s.id, date, requiredCert);
      const cert = requiredCert ? validCert(db, s.id, requiredCert, date) : undefined;
      return { ...s, eligible: issues.length === 0, issues, cert_valid_till: cert?.valid_till ?? null };
    })
    .sort((a, b) => Number(b.eligible) - Number(a.eligible) || a.open_jobs - b.open_jobs);
}

/** Load-balanced owner for inbound leads: an available sales executive with the fewest open leads. */
export function pickSalesOwner(db: DB, date = today()): number | null {
  for (const role of ['sales', 'sales_manager']) {
    const candidates = all<{ id: number }>(
      db,
      `SELECT e.id FROM employees e
       JOIN users u ON u.employee_id = e.id AND u.active = 1 AND u.role = ?
       WHERE e.status = 'active'
       ORDER BY (SELECT COUNT(*) FROM leads l WHERE l.owner_id = e.id AND l.status IN ('new','contacted','qualified')),
                (SELECT MAX(l.id) FROM leads l WHERE l.owner_id = e.id), e.id`,
      role,
    );
    const available = candidates.find((c) => !leaveOn(db, c.id, date));
    if (available) return available.id;
  }
  return null;
}
