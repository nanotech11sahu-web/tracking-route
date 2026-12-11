import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useVirtualizer } from '@tanstack/react-virtual';
import { AnimatePresence, motion } from 'framer-motion';
import { Battery, Crosshair, LocateFixed, Maximize2, Minus, Phone, Plus, Route, Search, Store, Target, User, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { ago, initials, km, STATUS_LABEL, time } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import type { LiveEmployee, LiveStatus } from '@/lib/types';
import { MapView, MarkerCluster, type MapHandle, type ViewState } from '@/maps';
import { useLive } from '@/stores/live';
import { Button, cx, Empty, IconButton, Select, STATUS_ICON, STATUS_VAR, StatusPill, Switch } from '@/components/ui';
import { pinHtml } from './live/markers';

const STALE_MS = 5 * 60000;
const FILTERS: Array<{ v: LiveStatus | 'ALL'; label: string }> = [
  { v: 'ALL', label: 'All' },
  { v: 'ON_DUTY_MOVING', label: 'Moving' },
  { v: 'ON_DUTY_STOPPED', label: 'Stopped' },
  { v: 'OFFLINE', label: 'No signal' },
  { v: 'GPS_OFF', label: 'GPS off' },
  { v: 'OFF_DUTY', label: 'Off duty' },
];
const RANK: Record<LiveStatus, number> = { GPS_OFF: 0, OFFLINE: 1, ON_DUTY_MOVING: 2, ON_DUTY_STOPPED: 3, OFF_DUTY: 4 };

export function LiveMapPage() {
  const { employees, order, selectedId, select, follow, setFollow, statusFilter, setStatusFilter, teamFilter, setTeamFilter, search, setSearch } = useLive();
  const now = useNow(10000);
  const map = useRef<MapHandle>(null);
  const [view, setView] = useState<ViewState | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const fitted = useRef(false);

  const all = useMemo(() => order.map((id) => employees[id]).filter(Boolean), [order, employees]);
  const teams = useMemo(() => [...new Set(all.map((e) => e.team).filter(Boolean))].sort() as string[], [all]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: all.length };
    all.forEach((e) => (c[e.status] = (c[e.status] ?? 0) + 1));
    return c;
  }, [all]);
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all
      .filter((e) => (statusFilter === 'ALL' || e.status === statusFilter) && (!teamFilter || e.team === teamFilter) && (!q || `${e.name} ${e.employeeCode}`.toLowerCase().includes(q)))
      .sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name));
  }, [all, statusFilter, teamFilter, search]);
  const onMap = list.filter((e) => e.lat !== null && e.lng !== null && e.status !== 'OFF_DUTY');
  const selected = selectedId ? employees[selectedId] : null;

  useEffect(() => {
    if (fitted.current || !onMap.length || !map.current) return;
    fitted.current = true;
    map.current.fitBounds(onMap.map((e) => [e.lat as number, e.lng as number]), 80, 15);
  }, [onMap.length, view !== null]);

  useEffect(() => {
    if (follow && selected?.lat != null && selected.lng != null) map.current?.panTo(selected.lat, selected.lng);
  }, [follow, selected?.lat, selected?.lng]);

  const focus = (id: string) => {
    select(id);
    const e = employees[id];
    if (e?.lat != null && e.lng != null) map.current?.panTo(e.lat, e.lng, Math.max(map.current.getZoom(), 15));
  };

  const items = onMap.map((e) => {
    const stale = !!e.lastPointAt && now - new Date(e.lastPointAt).getTime() > STALE_MS;
    return {
      id: e.employeeId,
      lat: e.lat as number,
      lng: e.lng as number,
      html: pinHtml(e, e.employeeId === selectedId, stale),
      tooltip: `${e.name}, ${e.currentVisit ? 'at ' + e.currentVisit.businessName : STATUS_LABEL[e.status].toLowerCase()}, ${ago(e.lastPointAt, now)}`,
      zIndex: e.employeeId === selectedId ? 1000 : e.status === 'ON_DUTY_MOVING' ? 500 : 0,
    };
  });

  return (
    <div className="relative h-full min-h-[480px]">
      <MapView ref={map} center={[22.5, 79]} zoom={5} className="absolute inset-0 z-0" onViewChange={setView} onUserMove={() => follow && setFollow(false)} onClick={() => select(null)}>
        <MarkerCluster items={items} view={view} onClick={focus} onClusterClick={(lat, lng, z) => map.current?.panTo(lat, lng, z)} />
      </MapView>

      <AnimatePresence initial={false} mode="wait">
        {panelOpen ? (
          <motion.section
            key="panel"
            aria-label="Team list"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12, transition: { duration: 0.15, ease: [0.7, 0, 0.84, 0] } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="panel absolute top-3 bottom-3 left-3 z-[500] flex w-[min(360px,calc(100%-24px))] flex-col overflow-hidden max-sm:bottom-auto max-sm:max-h-[48%]"
          >
            <div className="space-y-3 border-b border-line p-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or code" aria-label="Search employees" className="h-9 w-full rounded-md border border-line-strong bg-surface pr-3 pl-9 text-sm outline-none focus:border-accent" />
                </div>
                <IconButton label="Hide list" onClick={() => setPanelOpen(false)}>
                  <Minus className="size-4" />
                </IconButton>
              </div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filter by status">
                {FILTERS.map((f) => {
                  const active = statusFilter === f.v;
                  const Icon = f.v === 'ALL' ? null : STATUS_ICON[f.v];
                  return (
                    <button
                      key={f.v}
                      role="radio"
                      aria-checked={active}
                      onClick={() => setStatusFilter(f.v)}
                      className={cx('inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors duration-150', active ? 'border-accent bg-accent-soft text-ink' : 'border-line text-ink-2 hover:border-line-strong')}
                    >
                      {Icon && <Icon className="size-3" style={{ color: STATUS_VAR[f.v as LiveStatus] }} aria-hidden />}
                      {f.label}
                      <span className="font-semibold text-ink">{counts[f.v] ?? 0}</span>
                    </button>
                  );
                })}
              </div>
              {teams.length > 0 && (
                <Select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} aria-label="Team" className="h-8">
                  <option value="">All teams</option>
                  {teams.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </Select>
              )}
            </div>
            <EmployeeList list={list} selectedId={selectedId} onPick={focus} now={now} />
          </motion.section>
        ) : (
          <motion.div key="open" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }} className="absolute top-3 left-3 z-[500]">
            <Button onClick={() => setPanelOpen(true)} className="shadow-md">
              <User className="size-4" /> Team ({list.length})
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="absolute top-3 right-3 z-[500] flex flex-col gap-1 rounded-lg border border-line bg-raised p-1 shadow-md">
        <IconButton label="Zoom in" onClick={() => map.current?.setZoom(map.current.getZoom() + 1)}>
          <Plus className="size-4" />
        </IconButton>
        <IconButton label="Zoom out" onClick={() => map.current?.setZoom(map.current.getZoom() - 1)}>
          <Minus className="size-4" />
        </IconButton>
        <IconButton label="Fit everyone on the map" onClick={() => onMap.length && map.current?.fitBounds(onMap.map((e) => [e.lat as number, e.lng as number]), 80, 15)}>
          <Maximize2 className="size-4" />
        </IconButton>
      </div>

      <Legend />

      <AnimatePresence>{selected && <LiveCard key={selected.employeeId} e={selected} now={now} follow={follow} setFollow={setFollow} onClose={() => select(null)} />}</AnimatePresence>
    </div>
  );
}

function EmployeeList({ list, selectedId, onPick, now }: { list: LiveEmployee[]; selectedId: string | null; onPick: (id: string) => void; now: number }) {
  const parent = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: list.length, getScrollElement: () => parent.current, estimateSize: () => 64, overscan: 8 });
  if (!list.length) return <Empty icon={Search} title="No one matches" body="Clear the search or pick another status." />;
  return (
    <div ref={parent} className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label="Employees">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((row) => {
          const e = list[row.index];
          const active = e.employeeId === selectedId;
          return (
            <button
              key={e.employeeId}
              role="option"
              aria-selected={active}
              onClick={() => onPick(e.employeeId)}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, height: row.size, transform: `translateY(${row.start}px)` }}
              className={cx('flex cursor-pointer items-center gap-3 border-b border-line px-3 text-left transition-colors duration-150', active ? 'bg-accent-soft' : 'hover:bg-accent-soft')}
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-xs font-semibold" style={{ boxShadow: `0 0 0 2px ${STATUS_VAR[e.status]}` }}>
                {initials(e.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{e.name}</span>
                <span className="flex items-center gap-2 text-xs text-ink-3">
                  <StatusPill status={e.status} />
                  {e.status !== 'OFF_DUTY' && e.lastPointAt && <span>{ago(e.lastPointAt, now)}</span>}
                </span>
                {e.currentVisit && <span className="mt-0.5 flex items-center gap-1 truncate text-xs font-medium text-accent"><Store className="size-3 shrink-0" aria-hidden />At {e.currentVisit.businessName}</span>}
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm font-semibold">{km(e.todayDistanceM)}</span>
                {e.batteryPct !== null && (
                  <span className={cx('flex items-center justify-end gap-1 text-xs', e.batteryPct <= 15 ? 'text-crit' : 'text-ink-3')}>
                    <Battery className="size-3" aria-hidden />
                    {Math.round(e.batteryPct)}%
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <div className="absolute right-3 bottom-6 z-[500] flex flex-col items-end">
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.15 }} className="panel mb-2 space-y-2 p-3 text-xs">
            {(['ON_DUTY_MOVING', 'ON_DUTY_STOPPED', 'OFFLINE', 'GPS_OFF'] as LiveStatus[]).map((s) => (
              <div key={s} className="flex items-center gap-2">
                <span className="size-3 rounded-full border-2 bg-raised" style={{ borderColor: STATUS_VAR[s] }} />
                <StatusPill status={s} />
              </div>
            ))}
            <p className="max-w-44 text-ink-3">Arrows show heading. Pins fade when a phone has not reported for 5 minutes.</p>
          </motion.div>
        )}
      </AnimatePresence>
      <Button size="sm" onClick={() => setOpen(!open)} aria-expanded={open} className="shadow-md">
        <Target className="size-3.5" /> Legend
      </Button>
    </div>
  );
}

function LiveCard({ e, now, follow, setFollow, onClose }: { e: LiveEmployee; now: number; follow: boolean; setFollow: (f: boolean) => void; onClose: () => void }) {
  const locate = useMutation({
    mutationFn: () => api.post<{ sent: boolean; reason?: string }>(`/admin/employees/${e.employeeId}/locate-now`),
    onSuccess: (r) =>
      r.sent
        ? toast.success('Location request sent', { description: `${e.name}'s phone will report within a minute.` })
        : toast.warning('Could not reach the phone', { description: r.reason === 'NO_FCM_TOKEN' ? 'The app has not registered for push messages yet.' : 'Push messages are not set up on the server.' }),
    onError: (err) => toast.error((err as Error).message),
  });
  const rows: Array<[string, React.ReactNode]> = [
    ...(e.currentVisit ? ([['At shop', `${e.currentVisit.businessName} since ${time(e.currentVisit.since)}`]] as Array<[string, React.ReactNode]>) : []),
    ['Since', e.since ? time(e.since) : '—'],
    ['Speed', e.speedMps !== null ? `${Math.round(e.speedMps * 3.6)} km/h` : '—'],
    ['Accuracy', e.accuracyM !== null ? `±${Math.round(e.accuracyM)} m` : '—'],
    ['Battery', e.batteryPct !== null ? `${Math.round(e.batteryPct)}%` : '—'],
    ['Today', km(e.todayDistanceM)],
    ['Last event', e.lastEvent ? e.lastEvent.replace(/_/g, ' ').toLowerCase() : '—'],
  ];
  return (
    <motion.aside
      aria-label={`${e.name} live card`}
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 16, transition: { duration: 0.15, ease: [0.7, 0, 0.84, 0] } }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="panel absolute top-3 right-16 z-[600] w-[min(340px,calc(100%-24px))] overflow-hidden max-sm:top-auto max-sm:right-3 max-sm:bottom-3"
    >
      <div className="flex items-start gap-3 border-b border-line p-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-surface font-semibold" style={{ boxShadow: `0 0 0 3px ${STATUS_VAR[e.status]}` }}>
          {initials(e.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{e.name}</p>
          <p className="text-xs text-ink-3">
            {e.employeeCode}
            {e.team ? `, ${e.team} team` : ''}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <StatusPill status={e.status} />
            <span className="text-xs text-ink-3">{ago(e.lastPointAt, now)}</span>
          </div>
        </div>
        <IconButton label="Close card" onClick={onClose} className="-mt-1 -mr-1">
          <X className="size-4" />
        </IconButton>
      </div>
      {e.isMock && <p className="bg-[color-mix(in_srgb,var(--crit)_12%,transparent)] px-4 py-2 text-xs font-medium text-crit">The last point came from a fake GPS app.</p>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-ink-3">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="flex items-center justify-between border-t border-line px-4 py-3">
        <label className="flex items-center gap-2 text-sm" htmlFor="follow">
          <Crosshair className="size-4 text-ink-3" aria-hidden /> Keep centred on map
        </label>
        <Switch id="follow" checked={follow} onChange={setFollow} label="Keep centred on map" />
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
        <Link to="/employees/$id" params={{ id: e.employeeId }} className="col-span-2">
          <Button variant="primary" className="w-full">
            <Route className="size-4" /> View today&apos;s route
          </Button>
        </Link>
        <Button onClick={() => locate.mutate()} busy={locate.isPending} disabled={!e.sessionId}>
          <LocateFixed className="size-4" /> Locate now
        </Button>
        <a href={`tel:+91${e.phone}`}>
          <Button className="w-full">
            <Phone className="size-4" /> Call
          </Button>
        </a>
      </div>
    </motion.aside>
  );
}
