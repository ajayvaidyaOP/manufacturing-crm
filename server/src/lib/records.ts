import { get, getSetting, insert, type DB } from '../db/index.js';
import type { AuthUser } from './auth.js';
import { DEFAULT_COMPANY } from './constants.js';
import { financialYear, today } from './time.js';

export function audit(db: DB, user: AuthUser | null | undefined, action: string, entity: string, entityId: number | null, summary?: string) {
  insert(db, 'audit_log', {
    user_id: user?.id ?? null,
    user_name: user?.name ?? 'System',
    action,
    entity,
    entity_id: entityId,
    summary: summary ?? null,
  });
}

/** FY-scoped running numbers such as CI/QT/2026-27/0007. Call inside the insert transaction. */
export function docNumber(db: DB, code: string, date = today()): string {
  const fy = financialYear(date);
  const { docPrefix } = getSetting(db, 'company', DEFAULT_COMPANY);
  const row = get<{ value: number }>(
    db,
    `INSERT INTO counters (key, value) VALUES (?, 1)
     ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value`,
    `${code}:${fy}`,
  )!;
  return `${docPrefix}/${code}/${fy}/${String(row.value).padStart(4, '0')}`;
}
