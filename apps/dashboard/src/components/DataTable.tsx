import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { cx, Skeleton } from './ui';
import { Pagination } from './Pagination';

export function DataTable<T>({ data, columns, loading, empty, onRowClick, rowClass, toolbar, footer, maxHeight = 640, getRowId, paging, paginate = true, unit }: {
  data: T[];
  columns: Array<ColumnDef<T, unknown>>;
  loading?: boolean;
  empty: ReactNode;
  onRowClick?: (row: T) => void;
  rowClass?: (row: T) => string | undefined;
  toolbar?: ReactNode;
  footer?: ReactNode;
  maxHeight?: number;
  getRowId?: (row: T) => string;
  /** Server paging: `data` is the current page and `total` counts every matching row. Omit for in-browser paging. */
  paging?: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize: (n: number) => void };
  paginate?: boolean;
  unit?: string;
}) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const table = useReactTable({ data, columns, state: { sorting }, onSortingChange: setSorting, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getRowId });
  const all = table.getRowModel().rows;
  const [cPage, setCPage] = useState(1);
  const [cSize, setCSize] = useState(25);
  const pages = Math.max(1, Math.ceil(all.length / cSize));
  const curPage = Math.min(cPage, pages);
  const rows = !paginate || paging ? all : all.slice((curPage - 1) * cSize, curPage * cSize);
  const showBar = paginate && (paging ? paging.total > 0 : all.length > 25);
  const parent = useRef<HTMLDivElement>(null);
  const virtual = !paginate && rows.length > 100;
  const v = useVirtualizer({ count: rows.length, getScrollElement: () => parent.current, estimateSize: () => 52, overscan: 10, enabled: virtual });
  const items = virtual ? v.getVirtualItems() : rows.map((_, i) => ({ index: i, start: 0, size: 0, key: i }));
  const padTop = virtual && items.length ? items[0].start : 0;
  const padBottom = virtual && items.length ? v.getTotalSize() - items[items.length - 1].start - items[items.length - 1].size : 0;

  return (
    <div className="panel overflow-hidden">
      {toolbar && <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">{toolbar}</div>}
      <div ref={parent} className="overflow-auto" style={{ maxHeight }}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-surface">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h) => {
                  const can = h.column.getCanSort();
                  const dir = h.column.getIsSorted();
                  return (
                    <th key={h.id} scope="col" aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined} className="border-b border-line px-4 py-2.5 text-left text-xs font-medium whitespace-nowrap text-ink-3">
                      {can ? (
                        <button onClick={h.column.getToggleSortingHandler()} className="inline-flex cursor-pointer items-center gap-1 hover:text-ink">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : <ChevronsUpDown className="size-3 opacity-50" />}
                        </button>
                      ) : (
                        flexRender(h.column.columnDef.header, h.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading &&
              Array.from({ length: 6 }, (_, i) => (
                <tr key={i} className="border-b border-line">
                  {columns.map((_, j) => (
                    <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-3/4" /></td>
                  ))}
                </tr>
              ))}
            {!loading && !rows.length && (
              <tr>
                <td colSpan={columns.length}>{empty}</td>
              </tr>
            )}
            {padTop > 0 && <tr style={{ height: padTop }} />}
            {!loading &&
              items.map((vi) => {
                const row = rows[vi.index];
                return (
                  <tr
                    key={row.id}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row.original) : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    className={cx('border-b border-line transition-colors duration-150 last:border-0', onRowClick && 'cursor-pointer hover:bg-accent-soft', rowClass?.(row.original))}
                  >
                    {row.getVisibleCells().map((c) => (
                      <td key={c.id} className="px-4 py-3 align-middle">{flexRender(c.column.columnDef.cell, c.getContext())}</td>
                    ))}
                  </tr>
                );
              })}
            {padBottom > 0 && <tr style={{ height: padBottom }} />}
          </tbody>
        </table>
      </div>
      {(footer || showBar) && (
        <div className="flex flex-col gap-2 border-t border-line px-4 py-2.5 text-sm text-ink-2">
          {footer && <div className="flex items-center justify-between">{footer}</div>}
          {showBar && (paging
            ? <Pagination {...paging} unit={unit} />
            : <Pagination page={curPage} pageSize={cSize} total={all.length} onPage={setCPage} onPageSize={(n) => (setCSize(n), setCPage(1))} unit={unit} />)}
        </div>
      )}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative min-w-56 flex-1 sm:max-w-xs">
      <svg className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-9 w-full rounded-md border border-line-strong bg-raised pr-3 pl-9 text-sm outline-none focus:border-accent" />
    </div>
  );
}
