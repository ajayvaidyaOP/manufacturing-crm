import { Router, type Request } from 'express';
import type { z } from 'zod';
import { all, get, insert, run, tx, update, type DB, type Row } from '../db/index.js';
import { requirePerm, type AuthUser } from './auth.js';
import { forbidden, notFound } from './errors.js';
import { OWNER_RESTRICTED, type Module } from './permissions.js';
import { audit } from './records.js';

export interface Ctx {
  db: DB;
  user: AuthUser;
  req: Request;
}

type Filter = string | ((value: string, ctx: Ctx) => [sql: string, params: unknown[]]);

export interface ResourceConfig {
  module: Module;
  table: string;
  entity: string;
  create: z.ZodObject;
  update?: z.ZodObject;
  /** SELECT … FROM <table> t … (main table must be aliased `t`). */
  select: string;
  search?: string[];
  filters?: Record<string, Filter>;
  sorts?: Record<string, string>;
  defaultSort: string;
  ownerColumn?: string;
  title?: (row: Row) => string;
  decorate?: (row: Row, ctx: Ctx) => Row;
  beforeCreate?: (data: Row, ctx: Ctx) => Row;
  afterCreate?: (row: Row, ctx: Ctx) => void;
  beforeUpdate?: (data: Row, existing: Row, ctx: Ctx) => Row;
  afterUpdate?: (row: Row, existing: Row, ctx: Ctx) => void;
  beforeDelete?: (existing: Row, ctx: Ctx) => void;
}

export const queryParam = (req: Request, key: string) => {
  const value = req.query[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

export const idParam = (req: Request, key = 'id') => {
  const value = Number(req.params[key]);
  if (!Number.isInteger(value) || value <= 0) throw notFound();
  return value;
};

/** Builds WHERE/ORDER/LIMIT for a list endpoint and returns the page plus total count. */
export function listRows(ctx: Ctx, cfg: Pick<ResourceConfig, 'select' | 'search' | 'filters' | 'sorts' | 'defaultSort' | 'ownerColumn'>, extra: [string, unknown[]][] = []) {
  const { req, db } = ctx;
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, values: unknown[]) => {
    where.push(sql);
    params.push(...values);
  };

  for (const [sql, values] of extra) add(sql, values);

  const q = queryParam(req, 'q');
  if (q && cfg.search?.length) {
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    add(`(${cfg.search.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`, cfg.search.map(() => like));
  }
  for (const [key, filter] of Object.entries(cfg.filters ?? {})) {
    const value = queryParam(req, key);
    if (value === undefined) continue;
    if (typeof filter === 'string') add(`${filter} = ?`, [value]);
    else add(...filter(value, ctx));
  }
  if (queryParam(req, 'mine') === '1' && cfg.ownerColumn) add(`t.${cfg.ownerColumn} = ?`, [ctx.user.employeeId ?? -1]);

  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const sortKey = queryParam(req, 'sort');
  const sortColumn = sortKey ? cfg.sorts?.[sortKey] : undefined;
  const orderSql = sortColumn
    ? ` ORDER BY ${sortColumn} ${queryParam(req, 'dir') === 'desc' ? 'DESC' : 'ASC'} NULLS LAST, t.id DESC`
    : ` ORDER BY ${cfg.defaultSort}, t.id DESC`;
  const pageSize = Math.min(Math.max(Number(queryParam(req, 'pageSize') ?? 25) || 25, 1), 500);
  const page = Math.max(Number(queryParam(req, 'page') ?? 1) || 1, 1);

  const items = all(db, `${cfg.select}${whereSql}${orderSql} LIMIT ? OFFSET ?`, ...params, pageSize, (page - 1) * pageSize);
  const { n } = get<{ n: number }>(db, `SELECT COUNT(*) AS n FROM (${cfg.select}${whereSql})`, ...params)!;
  return { items, total: n, page, pageSize };
}

export function assertCanEdit(user: AuthUser, existing: Row, ownerColumn = 'owner_id') {
  const owner = existing[ownerColumn];
  if (OWNER_RESTRICTED.includes(user.role) && owner != null && owner !== user.employeeId) {
    throw forbidden('Only the owner or a manager can change this record');
  }
}

const clean = (data: Row) => Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));

export function resourceRouter(db: DB, cfg: ResourceConfig): Router {
  const router = Router();
  const ctxOf = (req: Request): Ctx => ({ db, user: req.user!, req });
  const find = (id: number) => get(db, `${cfg.select} WHERE t.id = ?`, id);
  const mustFind = (id: number) => {
    const row = find(id);
    if (!row) throw notFound(cfg.entity);
    return row;
  };
  const present = (row: Row, ctx: Ctx) => (cfg.decorate ? cfg.decorate(row, ctx) : row);

  router.get('/', requirePerm(cfg.module, 'r'), (req, res) => {
    const ctx = ctxOf(req);
    const result = listRows(ctx, cfg);
    res.json({ ...result, items: result.items.map((r) => present(r, ctx)) });
  });

  router.get('/:id', requirePerm(cfg.module, 'r'), (req, res) => {
    res.json(present(mustFind(idParam(req)), ctxOf(req)));
  });

  router.post('/', requirePerm(cfg.module, 'c'), (req, res) => {
    const ctx = ctxOf(req);
    let data = clean(cfg.create.parse(req.body ?? {}) as Row);
    // Creation skips nulls so column defaults apply.
    data = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null));
    if (cfg.ownerColumn && data[cfg.ownerColumn] === undefined) data[cfg.ownerColumn] = ctx.user.employeeId;

    const row = tx(db, () => {
      if (cfg.beforeCreate) data = cfg.beforeCreate(data, ctx);
      const newId = insert(db, cfg.table, data);
      const created = mustFind(newId);
      cfg.afterCreate?.(created, ctx);
      audit(db, ctx.user, 'create', cfg.entity, newId, cfg.title?.(created));
      return mustFind(newId);
    });
    res.status(201).json(present(row, ctx));
  });

  router.patch('/:id', requirePerm(cfg.module, 'u'), (req, res) => {
    const ctx = ctxOf(req);
    const recordId = idParam(req);
    const existing = mustFind(recordId);
    if (cfg.ownerColumn) assertCanEdit(ctx.user, existing, cfg.ownerColumn);
    let data = clean((cfg.update ?? cfg.create.partial()).parse(req.body ?? {}) as Row);
    if (
      cfg.ownerColumn &&
      OWNER_RESTRICTED.includes(ctx.user.role) &&
      data[cfg.ownerColumn] !== undefined &&
      data[cfg.ownerColumn] !== existing[cfg.ownerColumn] &&
      data[cfg.ownerColumn] !== ctx.user.employeeId
    ) {
      throw forbidden('Only a manager can reassign records');
    }

    const row = tx(db, () => {
      if (cfg.beforeUpdate) data = cfg.beforeUpdate(data, existing, ctx);
      const changed = Object.keys(data).filter((k) => (data[k] ?? null) !== (existing[k] ?? null));
      update(db, cfg.table, recordId, data);
      const updated = mustFind(recordId);
      cfg.afterUpdate?.(updated, existing, ctx);
      if (changed.length) {
        audit(db, ctx.user, 'update', cfg.entity, recordId, `${cfg.title?.(updated) ?? ''} — changed ${changed.join(', ')}`);
      }
      return mustFind(recordId);
    });
    res.json(present(row, ctx));
  });

  router.delete('/:id', requirePerm(cfg.module, 'd'), (req, res) => {
    const ctx = ctxOf(req);
    const recordId = idParam(req);
    const existing = mustFind(recordId);
    tx(db, () => {
      cfg.beforeDelete?.(existing, ctx);
      run(db, `DELETE FROM ${cfg.table} WHERE id = ?`, recordId);
      audit(db, ctx.user, 'delete', cfg.entity, recordId, cfg.title?.(existing));
    });
    res.status(204).end();
  });

  return router;
}
