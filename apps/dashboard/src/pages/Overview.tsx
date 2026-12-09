import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { AnimatePresence, motion } from 'framer-motion';
import { Activity, Bell, ClipboardList, Radio } from 'lucide-react';
import { api, qs } from '@/lib/api';
import { ago, day, humanize, kmNum } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import type { Alert, LiveStatus, Summary } from '@/lib/types';
import { useLive } from '@/stores/live';
import { useUi } from '@/stores/ui';
import { ChartCard, CountUp, Donut, HBar, TimeArea } from '@/components/charts';
import { Empty, ErrorState, Page, PageHeader, Severity, Skeleton, STATUS_VAR, Stat } from '@/components/ui';

interface DailyItem { employeeId: string; name: string; firstIn: string | null; lastOut: string | null; distanceM: number; status: string }

function onDutyCurve(items: DailyItem[], date: string) {
  const start = new Date(date + 'T06:00:00+05:30').getTime();
  const out: Array<{ name: string; value: number }> = [];
  for (let t = start; t <= start + 16 * 3600000; t += 30 * 60000) {
    if (t > Date.now()) break;
    const n = items.filter((i) => i.firstIn && new Date(i.firstIn).getTime() <= t && (!i.lastOut || new Date(i.lastOut).getTime() >= t)).length;
    out.push({ name: new Date(t + 5.5 * 3600000).toISOString().slice(11, 16), value: n });
  }
  return out;
}

export function OverviewPage() {
  const date = useUi((s) => s.date);
  const navigate = useNavigate();
  const setStatus = useLive((s) => s.setStatusFilter);
  const alertsV = useLive((s) => s.alertsVersion);
  const feed = useLive((s) => s.feed);
  const now = useNow(15000);

  const summary = useQuery({ queryKey: ['summary', date, alertsV], queryFn: () => api.get<Summary>('/admin/dashboard/summary' + qs({ date })), refetchInterval: 30000 });
  const daily = useQuery({ queryKey: ['daily', date], queryFn: () => api.get<{ items: DailyItem[] }>('/admin/reports/daily' + qs({ from: date, to: date })), refetchInterval: 60000 });
  const visits = useQuery({ queryKey: ['visit-report', date], queryFn: () => api.get<{ byOutcome: Record<string, number> }>('/admin/reports/visits' + qs({ from: date, to: date })) });
  const alerts = useQuery({ queryKey: ['alerts-day', date, alertsV], queryFn: () => api.page<Alert>('/admin/alerts?limit=100') });

  const toMap = (s: LiveStatus | 'ALL') => {
    setStatus(s);
    void navigate({ to: '/' });
  };

  const s = summary.data;
  const items = daily.data?.items ?? [];
  const kmData = items.filter((i) => i.distanceM > 0).sort((a, b) => b.distanceM - a.distanceM).slice(0, 12).map((i) => ({ id: i.employeeId, name: i.name, value: Number(kmNum(i.distanceM)) }));
  const curve = onDutyCurve(items, date);
  const outcomes = Object.entries(visits.data?.byOutcome ?? {}).map(([k, v]) => ({ name: humanize(k), value: v }));
  const dayAlerts = (alerts.data?.data ?? []).filter((a) => new Date(new Date(a.createdAt).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) === date);
  const byType = Object.entries(dayAlerts.reduce<Record<string, number>>((m, a) => ((m[a.type] = (m[a.type] ?? 0) + 1), m), {}))
    .map(([k, v]) => ({ name: humanize(k), value: v }))
    .sort((a, b) => b.value - a.value);
  const activity = [
    ...feed,
    ...dayAlerts.slice(0, 20).map((a) => ({ id: 'a' + a.id, at: a.createdAt, kind: 'alert' as const, text: `${a.employeeName}: ${a.message}`, employeeId: a.employeeId, severity: a.severity })),
  ]
    .filter((x, i, arr) => arr.findIndex((y) => y.id === x.id) === i)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 25);

  if (summary.isError) return <Page><ErrorState error={summary.error} retry={() => void summary.refetch()} /></Page>;

  return (
    <Page wide>
      <PageHeader title="Overview" description={`How the team is doing on ${day(date + 'T12:00:00+05:30')}. Select a tile to see those people on the live map.`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
        {!s
          ? Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-24" />)
          : (
            <>
              <Stat label="On duty" value={<><CountUp value={s.onDuty} /><span className="text-base font-normal text-ink-3"> / {s.employees}</span></>} sub={`${s.presentToday} present today`} onClick={() => toMap('ALL')} accent="var(--accent)" />
              <Stat label="Moving" value={<CountUp value={s.moving} />} onClick={() => toMap('ON_DUTY_MOVING')} accent={STATUS_VAR.ON_DUTY_MOVING} />
              <Stat label="No signal" value={<CountUp value={s.offline} />} onClick={() => toMap('OFFLINE')} accent={STATUS_VAR.OFFLINE} />
              <Stat label="GPS off" value={<CountUp value={s.gpsOff} />} onClick={() => toMap('GPS_OFF')} accent={STATUS_VAR.GPS_OFF} />
              <Stat label="Distance today" value={<><CountUp value={s.totalDistanceM / 1000} format={(n) => n.toFixed(1)} /> <span className="text-base font-normal text-ink-3">km</span></>} sub={s.estimatedDistanceM ? `+${kmNum(s.estimatedDistanceM)} km estimated in gaps` : 'GPS distance only'} onClick={() => void navigate({ to: '/reports' })} />
              <Stat label="Visits" value={<CountUp value={s.visits} />} onClick={() => void navigate({ to: '/visits' })} />
              <Stat label="Open alerts" value={<CountUp value={s.openAlerts} />} onClick={() => void navigate({ to: '/alerts' })} accent={s.openAlerts ? 'var(--crit)' : undefined} />
            </>
          )}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="grid gap-4 lg:col-span-2 md:grid-cols-2">
          <ChartCard title="Distance by employee" caption="GPS km today. Select a bar to open that person." table={{ headers: ['Employee', 'Km'], rows: kmData.map((d) => [d.name, d.value]) }}>
            {daily.isLoading ? <Skeleton className="h-56" /> : kmData.length ? <HBar data={kmData} unit="km" onClick={(id) => void navigate({ to: '/employees/$id', params: { id } })} /> : <Empty icon={Activity} title="No distance yet" body="Km appear here once someone punches in and moves." />}
          </ChartCard>
          <ChartCard title="People on duty through the day" caption="Every 30 minutes, 06:00 to 22:00" table={{ headers: ['Time', 'On duty'], rows: curve.map((c) => [c.name, c.value]) }}>
            {daily.isLoading ? <Skeleton className="h-56" /> : <TimeArea data={curve} unit="on duty" />}
          </ChartCard>
          <ChartCard title="Visits by outcome" table={{ headers: ['Outcome', 'Visits'], rows: outcomes.map((o) => [o.name, o.value]) }}>
            {outcomes.length ? <Donut data={outcomes} /> : <Empty icon={ClipboardList} title="No visits logged" body="Client check-ins from the app show up here." />}
          </ChartCard>
          <ChartCard title="Alerts by type" table={{ headers: ['Type', 'Alerts'], rows: byType.map((o) => [o.name, o.value]) }}>
            {byType.length ? <HBar data={byType} color="var(--crit)" /> : <Empty icon={Bell} title="No alerts today" body="Everything looks normal so far." />}
          </ChartCard>
        </div>

        <section className="panel flex max-h-[760px] flex-col" aria-label="Recent activity">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="font-semibold">Recent activity</h2>
            <span className="flex items-center gap-1.5 text-xs text-ink-3"><Radio className="size-3.5 text-moving" aria-hidden /> Updates live</span>
          </div>
          <ol className="min-h-0 flex-1 overflow-y-auto px-5 py-2" aria-live="polite">
            <AnimatePresence initial={false}>
              {activity.map((a) => (
                <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} className="flex gap-3 border-b border-line py-3 last:border-0">
                  <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: a.kind === 'alert' ? (a.severity === 'CRITICAL' ? 'var(--crit)' : 'var(--warn)') : a.kind === 'visit' ? 'var(--stopped)' : 'var(--moving)' }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    {a.employeeId ? <Link to="/employees/$id" params={{ id: a.employeeId }} className="text-sm hover:underline">{a.text}</Link> : <p className="text-sm">{a.text}</p>}
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-3">
                      {a.kind === 'alert' && a.severity && <Severity level={a.severity} />}
                      <span>{ago(a.at, now)}</span>
                    </div>
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
            {!activity.length && <Empty icon={Activity} title="Quiet so far" body="Punches, visits and alerts appear here as they happen." />}
          </ol>
        </section>
      </div>
    </Page>
  );
}
