import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pagination, usePaging } from '@/components/Pagination';
import { useNavigate } from '@tanstack/react-router';
import { AnimatePresence, motion } from 'framer-motion';
import { BellOff, Check, CheckCheck, MapPin } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { ago, dateTime, humanize, istToday } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import type { Alert } from '@/lib/types';
import { useLive } from '@/stores/live';
import { useUi } from '@/stores/ui';
import { Button, cx, Empty, ErrorState, Page, PageHeader, Segmented, Select, Severity, Skeleton, Textarea } from '@/components/ui';

const TYPES = ['NO_PUNCH_IN', 'NO_SIGNAL', 'GPS_OFF', 'MOCK_LOCATION', 'PERMISSION_REVOKED', 'TIME_TAMPER', 'IMPOSSIBLE_JUMP', 'PUNCH_OUTSIDE_ZONE', 'LONG_STOP', 'LOW_BATTERY', 'AUTO_PUNCH_OUT', 'DEVICE_CHANGE_ATTEMPT', 'RISKY_DEVICE'];
const GROUPS = [{ k: 'CRITICAL', l: 'Critical' }, { k: 'WARNING', l: 'Warnings' }, { k: 'INFO', l: 'Information' }] as const;

export function AlertsPage() {
  const [status, setStatus] = useState<'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'>('OPEN');
  const [type, setType] = useState('');
  const [severity, setSeverity] = useState('');
  const [picked, setPicked] = useState<Alert | null>(null);
  const v = useLive((s) => s.alertsVersion);
  const now = useNow(30000);
  const pg = usePaging([status, type, severity]);
  const q = useQuery({
    queryKey: ['alerts', status, type, severity, v, pg.page, pg.size],
    queryFn: () => api.page<Alert>('/admin/alerts' + qs({ status, type, severity, limit: pg.size, page: pg.page })),
    placeholderData: keepPreviousData,
  });
  const all = q.data?.data ?? [];

  return (
    <Page wide>
      <PageHeader title="Alerts" description="Work through problems the system has spotted. Acknowledge to show you are on it; resolve with a note when it is handled." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented label="Alert status" value={status} onChange={(s) => { setStatus(s); setPicked(null); }} options={[{ value: 'OPEN', label: 'Open' }, { value: 'ACKNOWLEDGED', label: 'Acknowledged' }, { value: 'RESOLVED', label: 'Resolved' }]} />
        <Select value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Severity" className="h-9 w-auto"><option value="">Any severity</option>{GROUPS.map((g) => <option key={g.k} value={g.k}>{g.l}</option>)}</Select>
        <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Type" className="h-9 w-auto"><option value="">Any type</option>{TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="panel overflow-hidden">
          {q.isError ? <ErrorState error={q.error} retry={() => void q.refetch()} /> : q.isLoading ? <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div> : !all.length ? (
            <Empty icon={BellOff} title={status === 'OPEN' ? 'Nothing needs attention' : `No ${status.toLowerCase()} alerts`} body={status === 'OPEN' ? 'New alerts appear here the moment they happen.' : 'Try another filter.'} />
          ) : (
            <div>
              {GROUPS.map((g) => {
                const list = all.filter((a) => a.severity === g.k);
                if (!list.length) return null;
                return (
                  <section key={g.k} aria-label={g.l}>
                    <h2 className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-4 py-2 text-xs text-ink-3"><Severity level={g.k} /><span>{list.length}</span></h2>
                    <ul>
                      <AnimatePresence initial={false}>
                        {list.map((a) => (
                          <motion.li key={a.id} layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 16, transition: { duration: 0.15 } }} transition={{ duration: 0.2 }}>
                            <button onClick={() => setPicked(a)} className={cx('flex w-full cursor-pointer gap-3 border-b border-line px-4 py-3 text-left transition-colors duration-150', picked?.id === a.id ? 'bg-accent-soft' : 'hover:bg-accent-soft')} aria-current={picked?.id === a.id}>
                              <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: a.severity === 'CRITICAL' ? 'var(--crit)' : a.severity === 'WARNING' ? 'var(--warn)' : 'var(--stopped)' }} aria-hidden />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-baseline justify-between gap-2">
                                  <span className="truncate text-sm font-medium">{a.employeeName} <span className="font-normal text-ink-3">{a.employeeCode}</span></span>
                                  <span className="shrink-0 text-xs text-ink-3">{ago(a.createdAt, now)}</span>
                                </span>
                                <span className="block truncate text-sm text-ink-2">{a.message}</span>
                                <span className="text-xs text-ink-3">{humanize(a.type)}</span>
                              </span>
                            </button>
                          </motion.li>
                        ))}
                      </AnimatePresence>
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
          {(q.data?.meta?.total ?? 0) > 0 && <div className="border-t border-line px-4 py-2.5"><Pagination page={pg.page} pageSize={pg.size} total={q.data?.meta?.total ?? 0} onPage={pg.setPage} onPageSize={pg.setSize} unit="alerts" /></div>}
        </div>
        <AlertPane alert={picked} onDone={() => setPicked(null)} />
      </div>
    </Page>
  );
}

function AlertPane({ alert, onDone }: { alert: Alert | null; onDone: () => void }) {
  const [note, setNote] = useState('');
  const qc = useQueryClient();
  const navigate = useNavigate();
  const setDate = useUi((s) => s.setDate);
  const m = useMutation({
    mutationFn: (status: 'ACKNOWLEDGED' | 'RESOLVED') => api.patch<Alert>(`/admin/alerts/${alert?.id}`, { status, note: note || undefined }),
    onSuccess: (r) => {
      toast.success(r.status === 'RESOLVED' ? 'Alert resolved' : 'Alert acknowledged');
      setNote('');
      void qc.invalidateQueries({ queryKey: ['alerts'] });
      void qc.invalidateQueries({ queryKey: ['alerts-open'] });
      onDone();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  return (
    <aside className="panel sticky top-4 h-fit p-5" aria-label="Alert details">
      <AnimatePresence mode="wait">
        {!alert ? (
          <motion.p key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="py-10 text-center text-sm text-ink-2">Select an alert to see details and act on it.</motion.p>
        ) : (
          <motion.div key={alert.id} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="space-y-4">
            <div>
              <Severity level={alert.severity} />
              <h2 className="mt-1 text-lg font-semibold">{humanize(alert.type)}</h2>
              <p className="text-sm text-ink-2">{alert.message}</p>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div><dt className="text-xs text-ink-3">Employee</dt><dd className="font-medium">{alert.employeeName}</dd></div>
              <div><dt className="text-xs text-ink-3">Raised</dt><dd>{dateTime(alert.createdAt)}</dd></div>
              {alert.acknowledgedAt && <div><dt className="text-xs text-ink-3">Acknowledged</dt><dd>{dateTime(alert.acknowledgedAt)}</dd></div>}
              {alert.resolvedAt && <div><dt className="text-xs text-ink-3">Resolved</dt><dd>{dateTime(alert.resolvedAt)}</dd></div>}
            </dl>
            {alert.resolutionNote && <p className="rounded-md bg-surface p-3 text-sm">{alert.resolutionNote}</p>}
            <Button className="w-full" onClick={() => { setDate(new Date(new Date(alert.createdAt).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) || istToday()); void navigate({ to: '/employees/$id', params: { id: alert.employeeId } }); }}>
              <MapPin className="size-4" /> View on map at that moment
            </Button>
            {alert.status !== 'RESOLVED' && (
              <>
                <div>
                  <label htmlFor="note" className="text-sm font-medium">Note</label>
                  <Textarea id="note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="What you found or did, for example: called Ravi, phone battery died" className="mt-1.5" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {alert.status === 'OPEN' && <Button onClick={() => m.mutate('ACKNOWLEDGED')} busy={m.isPending && m.variables === 'ACKNOWLEDGED'}><Check className="size-4" /> Acknowledge</Button>}
                  <Button variant="primary" className={alert.status !== 'OPEN' ? 'col-span-2' : ''} onClick={() => m.mutate('RESOLVED')} busy={m.isPending && m.variables === 'RESOLVED'}><CheckCheck className="size-4" /> Resolve</Button>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
