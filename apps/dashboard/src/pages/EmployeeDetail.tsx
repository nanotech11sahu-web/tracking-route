import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, Camera, ChevronLeft, ChevronRight, CircleStop, Clock, LocateFixed, LogIn, LogOut, MapPin, Pause, Play, Power, Radio, ShieldAlert, Smartphone, Store, Unplug } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { day, dayShort, decodePolyline, duration, humanize, initials, istToday, km, kmNum, shiftDay, time, timeS, weekday } from '@/lib/format';
import type { Employee, RawPoint, Route, Session, TimelineItem } from '@/lib/types';
import { MapCircle, MapMarker, MapPolyline, MapView, type LatLng, type MapHandle } from '@/maps';
import { useLive } from '@/stores/live';
import { useAuth, isAdmin } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { liveSocket } from '@/lib/socket';
import { Badge, Button, Confirm, cx, Empty, ErrorState, IconButton, Page, Skeleton, StatusPill, Tip } from '@/components/ui';
import { purposeLabel, resultLabel } from '@/lib/visits';
import { VisitCard } from '@/components/VisitCard';
import { dotHtml } from './live/markers';

const SPEED_RAMP = ['#9fd8db', '#4fb8bd', '#0b6e75', '#05383c'];
const SPEED_STEPS = [1, 5, 12];
const speedColor = (mps: number) => SPEED_RAMP[SPEED_STEPS.findIndex((s) => mps < s) === -1 ? 3 : SPEED_STEPS.findIndex((s) => mps < s)];
const PLAY_SPEEDS = [1, 2, 4, 8, 16, 32];
const BASE_RATE = 60;

interface DailyItem { date: string; status: string; distanceM: number; onDutyS: number; firstIn: string | null }

export function EmployeeDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { date, setDate } = useUi();
  const live = useLive((s) => s.employees[id]);
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();

  const emp = useQuery({ queryKey: ['employee', id], queryFn: () => api.get<Employee>(`/admin/employees/${id}`) });
  const sessions = useQuery({ queryKey: ['emp-sessions', id, date], queryFn: () => api.get<Session[]>(`/admin/employees/${id}/sessions` + qs({ from: date, to: date })), refetchInterval: 30000 });
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sid = sessionId && sessions.data?.some((s) => s.id === sessionId) ? sessionId : sessions.data?.[0]?.id ?? null;

  useEffect(() => liveSocket.subscribe(id), [id]);
  useEffect(() => {
    const off = liveSocket.on('session.updated', (p) => {
      if (String(p.employeeId) === id) void qc.invalidateQueries({ queryKey: ['session', String(p.sessionId)] });
    });
    return off;
  }, [id]);

  if (emp.isError) return <Page><ErrorState error={emp.error} retry={() => void emp.refetch()} /></Page>;
  const e = emp.data;

  return (
    <Page wide>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Link to="/employees" className="grid size-9 place-items-center rounded-md text-ink-2 hover:bg-accent-soft" aria-label="Back to employees">
          <ArrowLeft className="size-4" />
        </Link>
        {e ? (
          <>
            <span className="grid size-14 place-items-center rounded-full bg-surface text-lg font-semibold" style={{ boxShadow: `0 0 0 3px ${live ? `var(--${live.status === 'ON_DUTY_MOVING' ? 'moving' : live.status === 'ON_DUTY_STOPPED' ? 'stopped' : live.status === 'GPS_OFF' ? 'crit' : 'offline'})` : 'var(--offline)'}` }}>
              {initials(e.name)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight">{e.name}</h1>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
                <span>{e.employeeCode}</span>
                {e.team && <span>{e.team} team</span>}
                {e.managerName && <span>Reports to {e.managerName}</span>}
                <span className="flex items-center gap-1"><Smartphone className="size-3.5" aria-hidden />{e.device ? `${e.device.manufacturer ?? ''} ${e.device.model ?? ''}`.trim() || 'Phone linked' : 'No phone linked'}</span>
                {live && <StatusPill status={live.status} />}
              </p>
            </div>
            <HeaderActions e={e} openSessionId={sessions.data?.find((s) => s.status === 'OPEN')?.id ?? null} canAdmin={isAdmin(me)} />
          </>
        ) : (
          <Skeleton className="h-14 w-80" />
        )}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border border-line bg-raised">
          <IconButton label="Previous day" onClick={() => setDate(shiftDay(date, -1))}><ChevronLeft className="size-4" /></IconButton>
          <span className="min-w-36 px-2 text-center text-sm font-medium">{weekday(date + 'T12:00:00+05:30')}, {day(date + 'T12:00:00+05:30')}</span>
          <IconButton label="Next day" disabled={date >= istToday()} onClick={() => setDate(shiftDay(date, 1))} className="disabled:opacity-40"><ChevronRight className="size-4" /></IconButton>
        </div>
        {date !== istToday() && <Button size="sm" variant="ghost" onClick={() => setDate(istToday())}>Back to today</Button>}
        {(sessions.data?.length ?? 0) > 1 && (
          <div className="flex gap-1" role="tablist" aria-label="Sessions">
            {sessions.data?.map((s, i) => (
              <button key={s.id} role="tab" aria-selected={s.id === sid} onClick={() => setSessionId(s.id)} className={cx('h-8 cursor-pointer rounded-md border px-3 text-sm', s.id === sid ? 'border-accent bg-accent-soft' : 'border-line')}>
                Session {i + 1}, {time(s.punchInAt)}
              </button>
            ))}
          </div>
        )}
      </div>

      {sessions.isLoading ? (
        <Skeleton className="h-[560px]" />
      ) : sid ? (
        <SessionView key={sid} sessionId={sid} />
      ) : (
        <div className="panel"><Empty icon={CircleStop} title="No work session on this day" body="Pick another day, or check the calendar below to find days with activity." /></div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Heatmap employeeId={id} onPick={setDate} selected={date} />
        <MonthSessions employeeId={id} onPick={(d, s) => { setDate(d); setSessionId(s); }} />
      </div>
    </Page>
  );
}

function HeaderActions({ e, openSessionId, canAdmin }: { e: Employee; openSessionId: string | null; canAdmin: boolean }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState<'close' | 'device' | null>(null);
  const locate = useMutation({ mutationFn: () => api.post<{ sent: boolean }>(`/admin/employees/${e.id}/locate-now`), onSuccess: (r) => (r.sent ? toast.success('Location request sent') : toast.warning('The phone could not be reached by push')) });
  const close = useMutation({
    mutationFn: () => api.post(`/admin/sessions/${openSessionId}/force-close`),
    onSuccess: () => { toast.success('Session ended', { description: `${e.name} has been punched out.` }); setConfirm(null); void qc.invalidateQueries(); },
    onError: (x) => toast.error((x as Error).message),
  });
  const reset = useMutation({
    mutationFn: () => api.post(`/admin/employees/${e.id}/reset-device`),
    onSuccess: () => { toast.success('Phone unlinked', { description: `${e.name} can now log in on a new phone.` }); setConfirm(null); void qc.invalidateQueries({ queryKey: ['employee', e.id] }); },
    onError: (x) => toast.error((x as Error).message),
  });
  return (
    <div className="flex flex-wrap gap-2">
      {openSessionId && <Button onClick={() => locate.mutate()} busy={locate.isPending}><LocateFixed className="size-4" /> Locate now</Button>}
      {openSessionId && <Button onClick={() => setConfirm('close')}><Power className="size-4" /> End session</Button>}
      {canAdmin && e.device && <Button onClick={() => setConfirm('device')}><Unplug className="size-4" /> Unlink phone</Button>}
      <Confirm open={confirm === 'close'} onOpenChange={(o) => !o && setConfirm(null)} title={`End ${e.name}'s session?`} body="Tracking stops now and the phone is told to punch out. This is recorded in the audit log." confirmLabel="End session" danger busy={close.isPending} onConfirm={() => close.mutate()} />
      <Confirm open={confirm === 'device'} onOpenChange={(o) => !o && setConfirm(null)} title={`Unlink ${e.name}'s phone?`} body="They are logged out on the current phone and can sign in on a new one. This is recorded in the audit log." confirmLabel="Unlink phone" danger busy={reset.isPending} onConfirm={() => reset.mutate()} />
    </div>
  );
}

function useRawPoints(sessionId: string, open: boolean) {
  return useQuery({
    queryKey: ['raw', sessionId],
    refetchInterval: open ? 30000 : false,
    queryFn: async () => {
      const out: RawPoint[] = [];
      let cursor: string | null | undefined;
      for (let i = 0; i < 20; i++) {
        const r = await api.page<RawPoint>(`/admin/sessions/${sessionId}/route` + qs({ simplify: 'false', limit: 100, cursor }));
        out.push(...r.data);
        cursor = r.meta?.nextCursor;
        if (!cursor) break;
      }
      return out;
    },
  });
}

function SessionView({ sessionId }: { sessionId: string }) {
  const session = useQuery({ queryKey: ['session', sessionId], queryFn: () => api.get<Session>(`/admin/sessions/${sessionId}`) });
  const open = session.data?.status === 'OPEN';
  const route = useQuery({ queryKey: ['route', sessionId, session.data?.pointCount], queryFn: () => api.get<Route>(`/admin/sessions/${sessionId}/route?simplify=true`), enabled: !!session.data });
  const raw = useRawPoints(sessionId, open);
  const timeline = useQuery({ queryKey: ['timeline', sessionId, session.data?.pointCount], queryFn: () => api.get<{ items: TimelineItem[] }>(`/admin/sessions/${sessionId}/timeline`), enabled: !!session.data });
  const map = useRef<MapHandle>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const pts = useMemo(() => (raw.data ?? []).filter((p) => !(p.flags & 5)).map((p) => ({ ...p, t: new Date(p.recordedAt).getTime() })), [raw.data]);
  const tStart = session.data ? new Date(session.data.punchInAt).getTime() : 0;
  const tEnd = session.data ? (session.data.punchOutAt ? new Date(session.data.punchOutAt).getTime() : Math.max(Date.now(), pts[pts.length - 1]?.t ?? 0)) : 0;
  const [t, setT] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(8);
  const cur = t ?? tEnd;

  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const dt = now - last;
      last = now;
      setT((prev) => {
        const next = (prev ?? tStart) + (dt / 1000) * BASE_RATE * speed * 1000;
        if (next >= tEnd) {
          setPlaying(false);
          return tEnd;
        }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, tStart, tEnd]);

  const playhead = useMemo<LatLng | null>(() => {
    if (!pts.length) return null;
    if (cur <= pts[0].t) return [pts[0].lat, pts[0].lng];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].t >= cur) {
        const a = pts[i - 1];
        const b = pts[i];
        const f = (cur - a.t) / Math.max(1, b.t - a.t);
        return [a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f];
      }
    }
    const l = pts[pts.length - 1];
    return [l.lat, l.lng];
  }, [pts, cur]);

  const speedRuns = useMemo(() => {
    const runs: Array<{ color: string; points: LatLng[] }> = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const dt = (b.t - a.t) / 1000;
      if (dt > 600) continue;
      const mps = b.speedMps ?? (dt > 0 ? Math.hypot((b.lat - a.lat) * 111320, (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180)) / dt : 0);
      const color = speedColor(mps);
      const last = runs[runs.length - 1];
      if (last && last.color === color && last.points[last.points.length - 1] === undefined) continue;
      if (last && last.color === color) last.points.push([b.lat, b.lng]);
      else runs.push({ color, points: [[a.lat, a.lng], [b.lat, b.lng]] });
    }
    return runs;
  }, [pts]);

  const gaps = (route.data?.segments ?? []).filter((s) => s.estimated);
  const items = timeline.data?.items ?? [];
  const activeIdx = useMemo(() => {
    let idx = -1;
    items.forEach((it, i) => {
      if (new Date(it.at).getTime() <= cur) idx = i;
    });
    return idx;
  }, [items, cur]);

  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !map.current || !route.data) return;
    const all: LatLng[] = [[route.data.start.lat, route.data.start.lng], ...route.data.segments.flatMap((s) => decodePolyline(s.polyline))];
    if (route.data.end?.lat != null) all.push([route.data.end.lat, route.data.end.lng as number]);
    map.current.fitBounds(all, 50, 16);
    fitted.current = true;
  }, [route.data, map.current]);

  if (session.isError) return <ErrorState error={session.error} retry={() => void session.refetch()} />;
  const s = session.data;

  return (
    <div className="space-y-4">
      {s ? <StatCards s={s} visits={items.filter((i) => i.kind === 'VISIT').length} /> : <Skeleton className="h-24" />}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="panel flex flex-col overflow-hidden">
          <div className="relative h-[480px] lg:h-[560px]">
            <MapView ref={map} center={s ? [s.punchInLat, s.punchInLng] : [22.5, 79]} zoom={14} className="absolute inset-0">
              {speedRuns.map((r, i) => (
                <MapPolyline key={'s' + i} points={r.points} color={r.color} weight={5} />
              ))}
              {!pts.length && route.data?.segments.filter((g) => !g.estimated).map((g) => <MapPolyline key={'r' + g.seq} points={decodePolyline(g.polyline)} color="var(--accent)" />)}
              {gaps.map((g) => (
                <MapPolyline key={'g' + g.seq} points={decodePolyline(g.polyline)} color="#d28e05" dashed weight={4} tooltip={`Estimated: ${km(g.distanceM)} over ${duration(g.durationS)} without GPS`} />
              ))}
              {items.map((it, i) => {
                const lat = it.data.lat as number | undefined;
                const lng = it.data.lng as number | undefined;
                if (lat == null || lng == null) return null;
                const hl = hoverIdx === i || activeIdx === i;
                if (it.kind === 'STOP') {
                  const r = Math.min(26, 10 + Math.sqrt((it.data.durationS as number) / 60) * 2);
                  return <MapMarker key={i} position={[lat, lng]} glide={false} size={r} zIndex={hl ? 900 : 100} html={`<div style="width:${r}px;height:${r}px;border-radius:50%;background:color-mix(in srgb,var(--stopped) ${hl ? 70 : 35}%,transparent);border:2px solid var(--stopped)"></div>`} tooltip={`Stopped ${duration(it.data.durationS as number)}${it.data.address ? ', ' + String(it.data.address).split(',').slice(0, 2).join(',') : ''}`} onClick={() => setHoverIdx(i)} />;
                }
                if (it.kind === 'PUNCH_IN' || it.kind === 'PUNCH_OUT') {
                  return <MapMarker key={i} position={[lat, lng]} glide={false} size={18} zIndex={800} html={dotHtml(it.kind === 'PUNCH_IN' ? 'var(--moving)' : 'var(--crit)', 18)} tooltip={`${it.kind === 'PUNCH_IN' ? 'Punch in' : 'Punch out'} at ${time(it.at)}`} />;
                }
                return null;
              })}
              {items.filter((it) => it.kind === 'VISIT').map((it, n) => {
                const c = it.data as { client?: string; lat?: number; lng?: number; result?: string | null; outcome?: string | null; purpose?: string | null; durationS?: number | null; followUpDate?: string | null; remarks?: string | null; shopAddress?: string | null; address?: string | null };
                const v = items.indexOf(it);
                const pos = c.lat != null && c.lng != null ? { lat: c.lat, lng: c.lng } : pts.find((p) => p.t >= new Date(it.at).getTime()) ?? pts[pts.length - 1];
                if (!pos) return null;
                const hl = hoverIdx === v || activeIdx === v;
                const label = resultLabel(c.result ?? null, c.outcome);
                const color = it.endAt ? 'var(--accent)' : 'var(--moving)';
                const html = `<div style="display:flex;align-items:center;gap:4px;transform:translate(0,0)"><div style="display:grid;place-items:center;width:26px;height:26px;border-radius:50%;background:${color};color:white;font-weight:700;font-size:12px;border:2px solid white;box-shadow:0 1px 3px rgba(0,0,0,.25)">${n + 1}</div></div>`;
                const card = <VisitCard active={hl} onClick={() => setHoverIdx(v)} v={{ n: n + 1, business: String(c.client ?? 'Visit'), checkInAt: it.at, checkOutAt: it.endAt ?? null, durationS: c.durationS ?? null, purpose: purposeLabel(c.purpose ?? null), result: label, resultCode: c.result ?? c.outcome ?? null, followUp: c.followUpDate ? day(c.followUpDate) : null, remarks: c.remarks ?? null, shopAddress: c.shopAddress ?? null, address: c.address ?? null }} />;
                return <MapMarker key={'v' + it.data.id} position={[pos.lat, pos.lng]} glide={false} size={26} zIndex={hl ? 960 : 700} html={html} card={card} cardSide={(['top', 'right', 'bottom', 'left'] as const)[n % 4]} tooltip={`${n + 1}. ${c.client}`} onClick={() => setHoverIdx(v)} />;
              })}
              {playhead && <MapMarker position={playhead} glide={false} size={22} zIndex={1000} html={`<div class="ft-pin" data-status="ON_DUTY_MOVING" style="width:22px;height:22px;font-size:0"></div>`} />}
              {hoverIdx !== null && items[hoverIdx]?.data.lat != null && <MapCircle center={[items[hoverIdx].data.lat as number, items[hoverIdx].data.lng as number]} radiusM={80} color="var(--accent)" />}
            </MapView>
            <div className="panel absolute bottom-3 left-3 z-[500] flex items-center gap-3 px-3 py-2 text-xs">
              <span className="text-ink-3">Speed</span>
              {['< 4', '4–18', '18–43', '43+'].map((l, i) => (
                <span key={l} className="flex items-center gap-1"><span className="h-1.5 w-4 rounded-full" style={{ background: SPEED_RAMP[i] }} />{l} km/h</span>
              ))}
              {gaps.length > 0 && <span className="flex items-center gap-1"><span className="h-0 w-4 border-t-2 border-dashed border-[#d28e05]" />Estimated</span>}
            </div>
          </div>
          {s && pts.length > 1 && (
            <PlaybackBar tStart={tStart} tEnd={tEnd} cur={cur} playing={playing} speed={speed} gaps={gaps.map((g) => [new Date(g.startedAt).getTime(), new Date(g.endedAt).getTime()])} onSeek={(v) => { setT(v); }} onToggle={() => { if (cur >= tEnd) setT(tStart); setPlaying(!playing); }} onSpeed={setSpeed} />
          )}
        </div>
        <Timeline items={items} loading={timeline.isLoading} activeIdx={activeIdx} hoverIdx={hoverIdx} onHover={setHoverIdx} onPick={(i) => { setT(new Date(items[i].at).getTime()); const it = items[i]; if (it.data.lat != null) map.current?.panTo(it.data.lat as number, it.data.lng as number, 16); }} selfieKey={s?.punchInSelfieKey ?? null} />
      </div>
    </div>
  );
}

function StatCards({ s, visits }: { s: Session; visits: number }) {
  const onDuty = ((s.punchOutAt ? new Date(s.punchOutAt).getTime() : Date.now()) - new Date(s.punchInAt).getTime()) / 1000;
  const total = s.movingTimeS + s.stoppedTimeS || 1;
  const riskTone = s.risk.level === 'HIGH' ? 'var(--crit)' : s.risk.level === 'MEDIUM' ? 'var(--warn)' : 'var(--moving)';
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <div className="panel p-4"><p className="text-sm text-ink-2">Distance (GPS)</p><p className="text-2xl font-semibold">{kmNum(s.totalDistanceM)} <span className="text-base font-normal text-ink-3">km</span></p><p className="text-xs text-ink-3">{s.pointCount} points</p></div>
      <div className="panel p-4"><p className="text-sm text-ink-2">Estimated in gaps</p><p className="text-2xl font-semibold">{kmNum(s.estimatedDistanceM)} <span className="text-base font-normal text-ink-3">km</span></p><p className="text-xs text-ink-3">{s.gapCount} gap{s.gapCount === 1 ? '' : 's'}</p></div>
      <div className="panel p-4"><p className="text-sm text-ink-2">Time on duty</p><p className="text-2xl font-semibold">{duration(onDuty)}</p><p className="text-xs text-ink-3">{time(s.punchInAt)} to {s.punchOutAt ? time(s.punchOutAt) : 'now'}</p></div>
      <div className="panel p-4">
        <p className="text-sm text-ink-2">Moving vs stopped</p>
        <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-line" role="img" aria-label={`Moving ${duration(s.movingTimeS)}, stopped ${duration(s.stoppedTimeS)}`}>
          <motion.span className="h-full bg-moving" initial={{ width: 0 }} animate={{ width: `${(s.movingTimeS / total) * 100}%` }} transition={{ duration: 0.3 }} />
          <span className="h-full flex-1 bg-stopped" />
        </div>
        <p className="mt-1.5 text-xs text-ink-3">{duration(s.movingTimeS)} moving, {duration(s.stoppedTimeS)} stopped</p>
      </div>
      <div className="panel p-4"><p className="text-sm text-ink-2">Shop visits</p><p className="text-2xl font-semibold">{visits}</p></div>
      <Tip label={s.risk.reasons.length ? s.risk.reasons.map(humanize).join(', ') : 'No warning signs in this session'}>
        <div className="panel cursor-help p-4" tabIndex={0}>
          <p className="flex items-center gap-1.5 text-sm text-ink-2"><ShieldAlert className="size-4" style={{ color: riskTone }} aria-hidden />Risk</p>
          <p className="text-2xl font-semibold">{humanize(s.risk.level)}</p>
          <p className="truncate text-xs text-ink-3">{s.risk.reasons.length ? s.risk.reasons.map(humanize).join(', ') : 'Nothing unusual'}</p>
        </div>
      </Tip>
    </div>
  );
}

function PlaybackBar({ tStart, tEnd, cur, playing, speed, gaps, onSeek, onToggle, onSpeed }: { tStart: number; tEnd: number; cur: number; playing: boolean; speed: number; gaps: Array<[number, number]>; onSeek: (t: number) => void; onToggle: () => void; onSpeed: (s: number) => void }) {
  const span = Math.max(1, tEnd - tStart);
  const pct = ((cur - tStart) / span) * 100;
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3">
      <button onClick={onToggle} aria-label={playing ? 'Pause playback' : 'Play route'} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-accent text-accent-ink hover:brightness-110">
        {playing ? <Pause className="size-4" /> : <Play className="size-4 translate-x-px" />}
      </button>
      <div className="relative min-w-48 flex-1">
        <div className="relative h-2 rounded-full bg-line">
          {gaps.map(([a, b], i) => (
            <span key={i} className="absolute inset-y-0 rounded-full bg-[repeating-linear-gradient(135deg,#d28e05_0_3px,transparent_3px_6px)]" style={{ left: `${((a - tStart) / span) * 100}%`, width: `${((b - a) / span) * 100}%` }} title="Gap, no GPS" />
          ))}
          <span className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </div>
        <input type="range" min={tStart} max={tEnd} step={1000} value={cur} onChange={(e) => onSeek(Number(e.target.value))} aria-label="Playback position" aria-valuetext={timeS(new Date(cur).toISOString())} className="absolute inset-0 h-2 w-full cursor-pointer opacity-0" />
        <div className="pointer-events-none absolute -top-1 size-4 -translate-x-1/2 rounded-full border-2 border-accent bg-raised shadow" style={{ left: `${pct}%` }} />
        <div className="mt-1.5 flex justify-between text-xs text-ink-3">
          <span>{time(new Date(tStart).toISOString())}</span>
          <span className="font-medium text-ink">{timeS(new Date(cur).toISOString())}</span>
          <span>{time(new Date(tEnd).toISOString())}</span>
        </div>
      </div>
      <div className="flex rounded-md border border-line" role="radiogroup" aria-label="Playback speed">
        {PLAY_SPEEDS.map((s) => (
          <button key={s} role="radio" aria-checked={speed === s} onClick={() => onSpeed(s)} className={cx('h-8 cursor-pointer px-2 text-xs', speed === s ? 'bg-accent-soft font-semibold text-accent' : 'text-ink-2 hover:text-ink')}>
            {s}×
          </button>
        ))}
      </div>
    </div>
  );
}

const KIND: Record<TimelineItem['kind'], { icon: typeof Clock; color: string; label: string }> = {
  PUNCH_IN: { icon: LogIn, color: 'var(--moving)', label: 'Punched in' },
  PUNCH_OUT: { icon: LogOut, color: 'var(--crit)', label: 'Punched out' },
  STOP: { icon: MapPin, color: 'var(--stopped)', label: 'Stop' },
  VISIT: { icon: Store, color: 'var(--accent)', label: 'Shop visit' },
  GAP: { icon: AlertTriangle, color: '#d28e05', label: 'Gap' },
  EVENT: { icon: Radio, color: 'var(--ink-3)', label: 'Phone event' },
};

function Selfie({ k }: { k: string }) {
  const q = useQuery({ queryKey: ['file', k], queryFn: () => api.get<{ url: string }>(`/admin/files/${k}`), staleTime: 240000, retry: false });
  const [big, setBig] = useState(false);
  if (q.isError) return <p className="text-xs text-ink-3"><Camera className="mr-1 inline size-3" />Selfie stored, preview unavailable</p>;
  if (!q.data) return <Skeleton className="size-16" />;
  return (
    <>
      <button onClick={() => setBig(true)} className="cursor-zoom-in" aria-label="Enlarge punch-in selfie">
        <img src={q.data.url} alt="Punch-in selfie" className="size-16 rounded-md object-cover" />
      </button>
      <AnimatePresence>
        {big && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="fixed inset-0 z-[1500] grid cursor-zoom-out place-items-center bg-ink/70 p-6" onClick={() => setBig(false)}>
            <motion.img initial={{ scale: 0.96 }} animate={{ scale: 1 }} src={q.data.url} alt="Punch-in selfie, enlarged" className="max-h-[80vh] rounded-lg" />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Timeline({ items, loading, activeIdx, hoverIdx, onHover, onPick, selfieKey }: { items: TimelineItem[]; loading: boolean; activeIdx: number; hoverIdx: number | null; onHover: (i: number | null) => void; onPick: (i: number) => void; selfieKey: string | null }) {
  const refs = useRef<Array<HTMLLIElement | null>>([]);
  useEffect(() => {
    if (activeIdx >= 0) refs.current[activeIdx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [activeIdx]);
  return (
    <section className="panel flex max-h-[640px] flex-col" aria-label="Day timeline">
      <h2 className="border-b border-line px-5 py-4 font-semibold">Timeline</h2>
      {loading ? (
        <div className="space-y-3 p-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : !items.length ? (
        <Empty icon={Clock} title="Nothing recorded yet" body="Stops, visits and phone events appear as the day goes on." />
      ) : (
        <ol className="relative min-h-0 flex-1 overflow-y-auto px-5 py-3">
          <span className="absolute top-6 bottom-6 left-[34px] w-px bg-line-strong" aria-hidden />
          {items.map((it, i) => {
            const k = KIND[it.kind];
            const d = it.data as Record<string, string | number | null>;
            const on = i === activeIdx || i === hoverIdx;
            const title = it.kind === 'EVENT' ? humanize(String(d.type)) : it.kind === 'VISIT' ? String(d.client) : it.kind === 'GAP' ? `No GPS for ${duration(Number(d.durationS))}` : it.kind === 'STOP' ? `Stopped ${duration(Number(d.durationS))}` : k.label;
            const sub =
              it.kind === 'STOP' ? (d.address ? String(d.address).split(',').slice(0, 3).join(',') : 'Finding the address') :
              it.kind === 'GAP' ? `Likely cause: ${humanize(String(d.cause))}. About ${km(Number(d.estimatedDistanceM))} estimated.` :
              it.kind === 'VISIT' ? [purposeLabel((d.purpose as string) ?? null), resultLabel((d.result as string) ?? null, d.outcome as string) ?? 'Still at the shop', d.durationS != null ? duration(Number(d.durationS)) : null, d.followUpDate ? `follow-up ${day(String(d.followUpDate))}` : null].filter(Boolean).join(' · ') :
              it.kind === 'PUNCH_OUT' && d.reason ? humanize(String(d.reason)) :
              it.kind === 'PUNCH_IN' && (d.flags as unknown as string[])?.filter((f) => f !== 'NO_SELFIE').length ? `Flags: ${(d.flags as unknown as string[]).filter((f) => f !== 'NO_SELFIE').map(humanize).join(', ')}` : '';
            return (
              <li
                key={i}
                ref={(el) => void (refs.current[i] = el)}
                onMouseEnter={() => onHover(i)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(i)}
                onClick={() => onPick(i)}
                onKeyDown={(e) => e.key === 'Enter' && onPick(i)}
                tabIndex={0}
                className={cx('relative flex cursor-pointer gap-3 rounded-md px-2 py-2.5 transition-colors duration-150', on ? 'bg-accent-soft' : 'hover:bg-accent-soft')}
              >
                <span className="relative z-10 grid size-7 shrink-0 place-items-center rounded-full border-2 bg-raised" style={{ borderColor: k.color }}>
                  <k.icon className="size-3.5" style={{ color: k.color }} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-sm font-medium">{title}</p>
                    <span className="shrink-0 text-xs text-ink-3">{time(it.at)}{it.endAt ? `–${time(it.endAt)}` : ''}</span>
                  </div>
                  {sub && <p className="text-xs text-ink-2">{sub}</p>}
                  {it.kind === 'PUNCH_IN' && selfieKey && <div className="mt-2"><Selfie k={selfieKey} /></div>}
                  {it.kind === 'VISIT' && d.remarks && <p className="mt-0.5 line-clamp-2 text-xs text-ink-3">“{String(d.remarks)}”</p>}
                  {it.kind === 'VISIT' && (it.data.flags as string[])?.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{(it.data.flags as string[]).map((f) => <Badge key={f} tone="warn">{humanize(f)}</Badge>)}</div>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

const HEAT: Record<string, string> = { PRESENT: 'var(--moving)', LATE: 'var(--warn)', HALF_DAY: '#f18a59', AUTO_PUNCH_OUT: 'var(--stopped)', ON_DUTY: 'var(--accent)', ABSENT: 'var(--crit)', WEEK_OFF: 'var(--line)', UPCOMING: 'transparent' };

function Heatmap({ employeeId, onPick, selected }: { employeeId: string; onPick: (d: string) => void; selected: string }) {
  const to = istToday();
  const from = shiftDay(to, -29);
  const q = useQuery({ queryKey: ['heat', employeeId, from], queryFn: () => api.get<{ items: DailyItem[] }>('/admin/reports/daily' + qs({ from, to, employeeId })) });
  const items = q.data?.items ?? [];
  const maxKm = Math.max(1, ...items.map((i) => i.distanceM));
  const pad = (new Date(from + 'T12:00:00Z').getUTCDay() + 6) % 7;
  return (
    <section className="panel p-5" aria-label="Last 30 days">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">Last 30 days</h2>
        <div className="flex flex-wrap gap-3 text-xs text-ink-2">
          {['PRESENT', 'LATE', 'HALF_DAY', 'ABSENT'].map((s) => <span key={s} className="flex items-center gap-1"><span className="size-2.5 rounded-sm" style={{ background: HEAT[s] }} />{humanize(s)}</span>)}
        </div>
      </div>
      {q.isLoading ? <Skeleton className="h-40" /> : (
        <div className="grid grid-cols-7 gap-1.5">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="text-center text-xs text-ink-3">{d}</span>)}
          {Array.from({ length: pad }, (_, i) => <span key={'p' + i} />)}
          {items.map((i) => (
            <Tip key={i.date} label={`${dayShort(i.date + 'T12:00:00+05:30')}: ${humanize(i.status)}${i.distanceM ? `, ${km(i.distanceM)}` : ''}`}>
              <button onClick={() => onPick(i.date)} aria-label={`${i.date} ${humanize(i.status)}`} className={cx('relative flex aspect-square cursor-pointer flex-col items-center justify-center rounded-md border text-xs transition-transform duration-150 hover:scale-105', i.date === selected ? 'border-ink' : 'border-line')}>
                <span className="absolute inset-x-1 bottom-1 rounded-sm" style={{ background: HEAT[i.status], height: `${Math.max(3, (i.distanceM / maxKm) * 60)}%`, opacity: i.status === 'WEEK_OFF' ? 1 : 0.85 }} />
                <span className="relative font-medium">{Number(i.date.slice(8))}</span>
              </button>
            </Tip>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-ink-3">Bar height shows km travelled that day.</p>
    </section>
  );
}

function MonthSessions({ employeeId, onPick }: { employeeId: string; onPick: (d: string, s: string) => void }) {
  const to = istToday();
  const from = to.slice(0, 8) + '01';
  const q = useQuery({ queryKey: ['month-sessions', employeeId, from], queryFn: () => api.get<Session[]>(`/admin/employees/${employeeId}/sessions` + qs({ from, to })) });
  return (
    <section className="panel flex max-h-[420px] flex-col" aria-label="Sessions this month">
      <h2 className="border-b border-line px-5 py-4 font-semibold">Sessions this month</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.isLoading ? <div className="p-5"><Skeleton className="h-32" /></div> : !q.data?.length ? <Empty icon={CircleStop} title="No sessions this month" /> : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface text-left text-xs text-ink-3">
              <tr><th className="px-5 py-2 font-medium">Day</th><th className="px-2 py-2 font-medium">Hours</th><th className="px-2 py-2 text-right font-medium">Km</th><th className="px-5 py-2 text-right font-medium">Risk</th></tr>
            </thead>
            <tbody>
              {q.data.map((s) => (
                <tr key={s.id} onClick={() => onPick(new Date(new Date(s.punchInAt).getTime() + 5.5 * 3600000).toISOString().slice(0, 10), s.id)} className="cursor-pointer border-t border-line hover:bg-accent-soft">
                  <td className="px-5 py-2.5">{dayShort(s.punchInAt)}</td>
                  <td className="px-2 py-2.5 text-ink-2">{time(s.punchInAt)}–{s.punchOutAt ? time(s.punchOutAt) : 'now'}</td>
                  <td className="px-2 py-2.5 text-right font-medium">{kmNum(s.totalDistanceM)}</td>
                  <td className="px-5 py-2.5 text-right"><Badge tone={s.risk.level === 'HIGH' ? 'crit' : s.risk.level === 'MEDIUM' ? 'warn' : 'good'}>{humanize(s.risk.level)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
