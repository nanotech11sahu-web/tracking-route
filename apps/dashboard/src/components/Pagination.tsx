import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { num } from '@/lib/format';
import { cx } from './ui';

export const PAGE_SIZES = [25, 50, 100];

/** Page number + page size that go back to page 1 whenever the filters change. */
export function usePaging(filters: unknown, initialSize = 25) {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(initialSize);
  const key = JSON.stringify(filters);
  useEffect(() => setPage(1), [key]);
  return { page, size, setPage, setSize: (n: number) => (setSize(n), setPage(1)) };
}

function pageList(page: number, pages: number): Array<number | '…'> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: Array<number | '…'> = [1];
  const lo = Math.max(2, page - 1), hi = Math.min(pages - 1, page + 1);
  if (lo > 2) out.push('…');
  for (let i = lo; i <= hi; i++) out.push(i);
  if (hi < pages - 1) out.push('…');
  out.push(pages);
  return out;
}

const btn = 'inline-flex size-8 cursor-pointer items-center justify-center rounded-md border border-line-strong text-sm tabular-nums transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40';

export function Pagination({ page, pageSize, total, onPage, onPageSize, unit = 'rows' }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize: (n: number) => void; unit?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="flex w-full flex-wrap items-center justify-between gap-3 text-sm text-ink-2">
      <span>{total ? `${num(from)}–${num(to)} of ${num(total)} ${unit}` : `0 ${unit}`}</span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="text-ink-3">Rows per page</span>
          <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))} className="h-8 cursor-pointer rounded-md border border-line-strong bg-raised px-2 text-sm">
            {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <div className="flex items-center gap-1">
          <button className={btn} disabled={page <= 1} onClick={() => onPage(1)} aria-label="First page"><ChevronsLeft className="size-4" /></button>
          <button className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></button>
          {pageList(page, pages).map((p, i) =>
            p === '…' ? <span key={'e' + i} className="px-1 text-ink-3">…</span> : (
              <button key={p} onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined} className={cx(btn, 'px-2', p === page && 'border-accent bg-accent-soft font-semibold text-accent')}>{p}</button>
            ),
          )}
          <button className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></button>
          <button className={btn} disabled={page >= pages} onClick={() => onPage(pages)} aria-label="Last page"><ChevronsRight className="size-4" /></button>
        </div>
      </div>
    </nav>
  );
}
