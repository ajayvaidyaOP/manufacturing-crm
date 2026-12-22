// Server-driven list: search, tabs, filters, sorting and paging live in the URL so
// links such as /leads?open=5 or /tenders?emd=refund_pending work and survive Back.
import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Download, Inbox, Search } from 'lucide-react';
import { toast } from 'sonner';
import { download, type Params } from '../lib/api';
import { useList } from '../lib/query';
import type { Row } from '../lib/types';
import type { Option } from './form';
import { Button, cx, Empty, ErrorNote, Loading, Pagination, Tabs } from './ui';

export interface Column<T = Row> {
  header: string;
  cell: (row: T) => ReactNode;
  sort?: string;
  className?: string;
  /** Hide on narrow screens. */
  hide?: 'sm' | 'md' | 'lg' | 'xl';
}

const HIDE = { sm: 'max-sm:hidden', md: 'max-md:hidden', lg: 'max-lg:hidden', xl: 'max-xl:hidden' };

export function useUrlState() {
  const [search, setSearch] = useSearchParams();
  const get = (key: string) => search.get(key) ?? '';
  const set = (patch: Record<string, string | number | null | undefined>, replace = true) =>
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v === null || v === undefined || v === '') next.delete(k);
          else next.set(k, String(v));
        }
        return next;
      },
      { replace },
    );
  return { get, set };
}

/** `?open=ID` drives record drawers. */
export function useOpenRecord() {
  const url = useUrlState();
  const id = url.get('open');
  return {
    id: id ? Number(id) : null,
    open: (recordId: number) => url.set({ open: recordId }, false),
    close: () => url.set({ open: null }),
  };
}

export interface ListTab {
  id: string;
  label: string;
  params?: Params;
}

export function ResourceList<T extends Row = Row>({
  path,
  params,
  columns,
  tabs,
  filters,
  searchPlaceholder = 'Search…',
  onRowClick,
  exportName,
  toolbar,
  empty = 'Nothing here yet',
  emptyHint,
  rowClass,
}: {
  path: string;
  params?: Params;
  columns: Column<T>[];
  tabs?: ListTab[];
  filters?: { name: string; label: string; options: Option[] }[];
  searchPlaceholder?: string;
  onRowClick?: (row: T) => void;
  /** CSV export under /api/exports/<name>.csv */
  exportName?: string;
  toolbar?: ReactNode;
  empty?: string;
  emptyHint?: ReactNode;
  rowClass?: (row: T) => string | undefined;
}) {
  const url = useUrlState();
  const tab = tabs?.find((t) => t.id === url.get('tab')) ?? tabs?.[0];
  const [query, setQuery] = useState(url.get('q'));

  useEffect(() => {
    if (query === url.get('q')) return;
    const timer = setTimeout(() => url.set({ q: query, page: null }), 300);
    return () => clearTimeout(timer);
  });

  const filterParams = Object.fromEntries((filters ?? []).map((f) => [f.name, url.get(f.name)]));
  const page = Number(url.get('page')) || 1;
  const sort = url.get('sort');
  const dir = url.get('dir');
  const list = useList<T>(path, { ...params, ...tab?.params, ...filterParams, q: url.get('q'), mine: url.get('mine'), page, sort, dir });

  const toggleSort = (key: string) => url.set({ sort: key, dir: sort === key && dir !== 'desc' ? 'desc' : 'asc', page: null });

  return (
    <div className="card flex min-h-0 flex-1 flex-col overflow-hidden">
      {tabs && (
        <div className="shrink-0 px-3 pt-2.5">
          <Tabs tabs={tabs} value={tab!.id} onChange={(id) => url.set({ tab: id === tabs[0].id ? null : id, page: null })} />
        </div>
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200/70 bg-slate-50/60 px-3.5 py-3">
        <label className="relative min-w-52 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500" />
          <input className="input pl-9" type="search" placeholder={searchPlaceholder} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        {filters?.map((f) => (
          <select key={f.name} className="input w-auto max-w-52" aria-label={f.label} value={url.get(f.name)} onChange={(e) => url.set({ [f.name]: e.target.value, page: null })}>
            <option value="">{f.label}: All</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ))}
        {toolbar}
        {exportName && (
          <Button
            icon={Download}
            onClick={() => download(`/exports/${exportName}.csv`, `${exportName}.csv`).catch((e) => toast.error(e.message))}
          >
            Export
          </Button>
        )}
      </div>

      {list.isError ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <ErrorNote error={list.error} />
        </div>
      ) : !list.data ? (
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <Loading />
        </div>
      ) : list.data.items.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center"><Empty icon={Inbox} title={url.get('q') ? `No matches for “${url.get('q')}”` : empty} hint={emptyHint} /></div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-full border-separate border-spacing-0 text-sm">
            <thead className="bg-brand-50">
              <tr>
                {columns.map((c) => (
                  <th key={c.header} className={cx('th', c.hide && HIDE[c.hide], c.className)}>
                    {c.sort ? (
                      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-slate-800" onClick={() => toggleSort(c.sort!)}>
                        {c.header}
                        {sort === c.sort && (dir === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60">
              {list.data.items.map((row) => (
                <tr
                  key={row.id}
                  onClick={onRowClick && (() => onRowClick(row))}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={onRowClick && ((e) => e.key === 'Enter' && onRowClick(row))}
                  className={cx(onRowClick && 'cursor-pointer outline-none transition-colors hover:bg-brand-50/70 focus-visible:bg-brand-50', rowClass?.(row))}
                >
                  {columns.map((c) => (
                    <td key={c.header} className={cx('td', c.hide && HIDE[c.hide], c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.data && <Pagination page={list.data.page} pageSize={list.data.pageSize} total={list.data.total} onPage={(p) => url.set({ page: p === 1 ? null : p })} />}
    </div>
  );
}
