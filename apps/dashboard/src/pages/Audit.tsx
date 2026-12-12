import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pagination, usePaging } from '@/components/Pagination';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronRight, ScrollText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api, qs } from '@/lib/api';
import { dateTime, istToday, shiftDay } from '@/lib/format';
import { Badge, Empty, ErrorState, Input, Page, PageHeader, Select, Skeleton, cx } from '@/components/ui';

interface Log { id: string; actorType: string; actorId: string | null; action: string; entity: string | null; entityId: string | null; before: unknown; after: unknown; ip: string | null; userAgent: string | null; at: string }

const ENTITIES = ['employee', 'user', 'settings', 'session', 'alert', 'client', 'geofence', 'report', 'app_version', 'auth'];

function diff(before: unknown, after: unknown) {
  const b = (before ?? {}) as Record<string, unknown>;
  const a = (after ?? {}) as Record<string, unknown>;
  if (typeof b !== 'object' || typeof a !== 'object') return [];
  return [...new Set([...Object.keys(b), ...Object.keys(a)])]
    .filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))
    .map((k) => ({ key: k, from: b[k], to: a[k] }));
}
const show = (v: unknown) => (v === undefined ? '—' : v === null ? 'empty' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function AuditPage() {
  const [from, setFrom] = useState(shiftDay(istToday(), -29));
  const [to, setTo] = useState(istToday());
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const pg = usePaging([from, to, entity, action]);
  const q = useQuery({
    queryKey: ['audit', from, to, entity, action, pg.page, pg.size],
    queryFn: () => api.page<Log>('/admin/audit-logs' + qs({ from, to, entity, action: action.trim(), page: pg.page, limit: pg.size })),
    placeholderData: keepPreviousData,
  });
  const rows = useMemo(() => q.data?.data ?? [], [q.data]);

  return (
    <Page>
      <PageHeader title="Audit log" description="Every change made in the dashboard or by the system, newest first. Entries cannot be edited." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" className="h-9 w-auto" />
        <Input type="date" value={to} min={from} max={istToday()} onChange={(e) => setTo(e.target.value)} aria-label="To" className="h-9 w-auto" />
        <Select value={entity} onChange={(e) => setEntity(e.target.value)} aria-label="Record type" className="h-9 w-auto"><option value="">Any record</option>{ENTITIES.map((e) => <option key={e} value={e}>{e.replace('_', ' ')}</option>)}</Select>
        <Input value={action} onChange={(e) => setAction(e.target.value)} placeholder="Exact action, like settings.update" aria-label="Action" className="h-9 w-64" />
      </div>
      <div className="panel overflow-hidden">
        {q.isError ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : q.isLoading ? (
          <div className="divide-y divide-line">{Array.from({ length: 8 }, (_, i) => <div key={i} className="p-4"><Skeleton className="h-6" /></div>)}</div>
        ) : rows.length === 0 ? <Empty icon={ScrollText} title="No entries in this range" body="Widen the dates or clear the filters." /> : (
          <ol className="divide-y divide-line">
            {rows.map((r) => {
              const changes = diff(r.before, r.after);
              const isOpen = open === r.id;
              return (
                <li key={r.id}>
                  <button onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-accent-soft">
                    <ChevronRight className={cx('size-4 shrink-0 text-ink-3 transition-transform duration-150', isOpen && 'rotate-90')} />
                    <code className="text-sm font-medium">{r.action}</code>
                    {r.entity && <span className="text-sm text-ink-2">{r.entity} {r.entityId && <span className="text-ink-3">#{r.entityId}</span>}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-3 text-xs text-ink-3">
                      <Badge tone={r.actorType === 'SYSTEM' ? 'neutral' : r.actorType === 'EMPLOYEE' ? 'warn' : 'accent'}>{r.actorType.toLowerCase()}{r.actorId ? ` ${r.actorId}` : ''}</Badge>
                      <time dateTime={r.at}>{dateTime(r.at)}</time>
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.15 }} className="border-t border-line bg-surface px-11 py-3 text-sm">
                        {changes.length ? (
                          <table className="w-full max-w-3xl">
                            <thead className="text-left text-xs text-ink-3"><tr><th className="py-1 font-medium">Field</th><th className="font-medium">Before</th><th className="font-medium">After</th></tr></thead>
                            <tbody>{changes.map((c) => <tr key={c.key} className="border-t border-line align-top"><td className="py-1.5 pr-4 font-medium">{c.key}</td><td className="max-w-xs pr-4 break-all text-crit/80 line-through decoration-1">{show(c.from)}</td><td className="max-w-xs break-all">{show(c.to)}</td></tr>)}</tbody>
                          </table>
                        ) : <p className="text-ink-2">No field changes recorded.</p>}
                        <p className="mt-2 text-xs text-ink-3">IP {r.ip ?? 'unknown'} · {r.userAgent ?? 'no user agent'}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {(q.data?.meta?.total ?? 0) > 0 && <div className="panel mt-3 px-4 py-2.5"><Pagination page={pg.page} pageSize={pg.size} total={q.data?.meta?.total ?? 0} onPage={pg.setPage} onPageSize={pg.setSize} unit="entries" /></div>}
    </Page>
  );
}
