import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { MIGRATIONS } from './schema.js';

export type DB = DatabaseSync;
export type Row = Record<string, any>;

export function openDb(file: string): DB {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: DB) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    tx(db, () => {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
    });
  }
}

const depth = new WeakMap<DB, number>();

/** Runs fn inside a transaction; nested calls use savepoints. */
export function tx<T>(db: DB, fn: () => T): T {
  const level = depth.get(db) ?? 0;
  const name = `sp_${level}`;
  db.exec(level === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
  depth.set(db, level + 1);
  try {
    const result = fn();
    db.exec(level === 0 ? 'COMMIT' : `RELEASE ${name}`);
    return result;
  } catch (err) {
    db.exec(level === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
    throw err;
  } finally {
    depth.set(db, level);
  }
}

const bind = (value: unknown): SQLInputValue => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object' && !(value instanceof Uint8Array)) return JSON.stringify(value);
  return value as SQLInputValue;
};

export function all<T = Row>(db: DB, sql: string, ...params: unknown[]): T[] {
  return db.prepare(sql).all(...params.map(bind)) as T[];
}

export function get<T = Row>(db: DB, sql: string, ...params: unknown[]): T | undefined {
  return db.prepare(sql).get(...params.map(bind)) as T | undefined;
}

export function run(db: DB, sql: string, ...params: unknown[]) {
  return db.prepare(sql).run(...params.map(bind));
}

/** Table and column names come from server code (never from request keys). */
export function insert(db: DB, table: string, data: Row): number {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`;
  return Number(run(db, sql, ...keys.map((k) => data[k])).lastInsertRowid);
}

export function update(db: DB, table: string, id: number, data: Row, touch = true): void {
  const keys = Object.keys(data).filter((k) => data[k] !== undefined);
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = ?`);
  if (touch) sets.push(`updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`);
  run(db, `UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`, ...keys.map((k) => data[k]), id);
}

export function getSetting<T>(db: DB, key: string, fallback: T): T {
  const row = get<{ value: string }>(db, 'SELECT value FROM settings WHERE key = ?', key);
  return row ? ({ ...fallback, ...JSON.parse(row.value) } as T) : fallback;
}

export function setSetting(db: DB, key: string, value: unknown) {
  run(
    db,
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    JSON.stringify(value),
  );
}
