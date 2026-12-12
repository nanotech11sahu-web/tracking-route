import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CalendarRange, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { dayShort, duration, humanize, istToday, kmNum, num, shiftDay, time } from '@/lib/format';
import { useLive } from '@/stores/live';
import { DataTable } from '@/components/DataTable';
import { ChartCard, Donut, HBar, TimeArea, seriesColor } from '@/components/charts';
import { Badge, Button, Empty, ErrorState, Input, Page, PageHeader, Segmented, Select, Skeleton, Stat } from '@/components/ui';

type Type = 'daily' | 'attendance' | 'distance' | 'visits';
type Totals = { present: number; late: number; halfDay: number; absent: number; autoPunchOut: number; distanceM: number };
interface DailyItem { date: string; employeeId: string; employeeCode: string; name: string; team: string | null; status: string; firstIn: string | null; lastOut: string | null; onDutyS: number; distanceM: number; estimatedDistanceM: number; visits: number; alerts: number }
interface AttRow { employeeId: string; employeeCode: string; name: string; team: string | null; totals: Totals }
interface DistRow { employeeId: string; employeeCode: string; name: string; team: string | null; sessions: number; distanceM: number; estimatedDistanceM: number; movingTimeS: number; stoppedTimeS: number; gaps: number }
interface VisitRow { employeeId: string; employeeCode: string; name: string; team: string | null; visits: number; flagged: number; avgDurationS: number; outcomes: Record<string, number> }
type Result = { items?: DailyItem[]; rows?: Array<AttRow & DistRow & VisitRow>; byDay?: Array<{ date: string; distanceM: number }>; byOutcome?: Record<string, number>; days?: string[] };

const PRESETS = [
  { label: 'Last 7 days', from: () => shiftDay(istToday(), -6) },
  { label: 'Last 30 days', from: () => shiftDay(istToday(), -29) },
  { label: 'This month', from: () => istToday().slice(0, 8) + '01' },
];

const STATUS_TONE: Record<string, 'good' | 'warn' | 'crit' | 'neutral' | 'accent'> = { PRESENT: 'good', LATE: 'warn', HALF_DAY: 'warn', ABSENT: 'crit', ON_DUTY: 'accent', AUTO_PUNCH_OUT: 'warn' };

export function ReportsBasicPage() {
  const [type, setType] = useState<Type>('daily');
  const [from, setFrom] = useState(shiftDay(istToday(), -6));
  const [to, setTo] = useState(istToday());
  const [team, setTeam] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const live = useLive((s) => s.employees);
  const people = Object.values(live).sort((a, b) => a.name.localeCompare(b.name));
  const teams = [...new Set(people.map((e) => e.team).filter(Boolean))] as string[];
  const params = { from, to, team, employeeId };
  const q = useQuery({ queryKey: ['report', type, params], queryFn: () => api.get<Result>(`/admin/reports/${type}` + qs(params)), placeholderData: (p) => p });

  const exp = useMutation({
    mutationFn: (format: 'csv' | 'xlsx') => api.download(`/admin/reports/${type}/export` + qs({ ...params, format })),
    onSuccess: (r) => {
      if (r.queued) toast('Export is being prepared', { description: 'It is a large report. You will get a download link here when it is ready.' });
      else toast.success('Export downloaded');
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <Page wide>
      <PageHeader title="Reports" description="Attendance, distance and visits for any range up to 92 days. Export what you see to CSV or Excel."
        actions={<>
          <Button onClick={() => exp.mutate('csv')} busy={exp.isPending && exp.variables === 'csv'}><FileText className="size-4" />Export CSV</Button>
          <Button variant="primary" onClick={() => exp.mutate('xlsx')} busy={exp.isPending && exp.variables === 'xlsx'}><FileSpreadsheet className="size-4" />Export Excel</Button>
        </>} />

      <div className="sticky top-0 z-20 -mx-4 mb-5 flex flex-wrap items-center gap-2 bg-canvas/90 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8">
        <Segmented label="Report" value={type} onChange={setType} options={[{ value: 'daily', label: 'Daily' }, { value: 'attendance', label: 'Attendance' }, { value: 'distance', label: 'Distance' }, { value: 'visits', label: 'Visits' }]} />
        <span className="mx-1 h-6 w-px bg-line" aria-hidden />
        <CalendarRange className="size-4 text-ink-3" aria-hidden />
        <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" className="h-9 w-auto" />
        <span className="text-ink-3">to</span>
        <Input type="date" value={to} min={from} max={istToday()} onChange={(e) => setTo(e.target.value)} aria-label="To" className="h-9 w-auto" />
        <Select aria-label="Quick range" className="h-9 w-auto" value="" onChange={(e) => { const p = PRESETS[Number(e.target.value)]; if (p) { setFrom(p.from()); setTo(istToday()); } }}>
          <option value="">Quick range</option>{PRESETS.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
        </Select>
        <Select aria-label="Team" className="h-9 w-auto" value={team} onChange={(e) => setTeam(e.target.value)}><option value="">All teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</Select>
        <Select aria-label="Employee" className="h-9 w-auto" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p.employeeId} value={p.employeeId}>{p.name}</option>)}</Select>
        {q.isFetching && !q.isLoading && <span className="text-xs text-ink-3">Updating</span>}
      </div>

      {q.isError ? <div className="panel"><ErrorState error={q.error} retry={() => void q.refetch()} /></div> : q.isLoading || !q.data ? <LoadingReport /> : (
        <div key={type} className="flex flex-col gap-4">
          {type === 'daily' && <Daily items={q.data.items ?? []} />}
          {type === 'attendance' && <Attendance rows={(q.data.rows ?? []) as AttRow[]} days={q.data.days?.length ?? 0} />}
          {type === 'distance' && <Distance rows={(q.data.rows ?? []) as DistRow[]} byDay={q.data.byDay ?? []} />}
          {type === 'visits' && <Visits rows={(q.data.rows ?? []) as VisitRow[]} byOutcome={q.data.byOutcome ?? {}} />}
        </div>
      )}
    </Page>
  );
}

function LoadingReport() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
      <Skeleton className="h-72" />
      <Skeleton className="h-96" />
    </div>
  );
}

const emptyRows = <Empty icon={Download} title="Nothing in this range" body="Widen the dates or clear the team and employee filters." />;

function Daily({ items }: { items: DailyItem[] }) {
  const byDate = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((i) => m.set(i.date, (m.get(i.date) ?? 0) + i.distanceM));
    return [...m.entries()].sort().map(([d, v]) => ({ name: dayShort(d), value: Number(kmNum(v)) }));
  }, [items]);
  const worked = items.filter((i) => i.onDutyS > 0);
  const cols = useMemo<Array<ColumnDef<DailyItem, unknown>>>(() => [
    { accessorKey: 'date', header: 'Date', cell: ({ getValue }) => dayShort(getValue() as string) },
    { accessorKey: 'name', header: 'Employee', cell: ({ row }) => <span><span className="font-medium">{row.original.name}</span> <span className="text-xs text-ink-3">{row.original.employeeCode}</span></span> },
    { accessorKey: 'status', header: 'Status', cell: ({ getValue }) => <Badge tone={STATUS_TONE[getValue() as string] ?? 'neutral'}>{humanize(getValue() as string)}</Badge> },
    { accessorKey: 'firstIn', header: 'In', cell: ({ getValue }) => time(getValue() as string) },
    { accessorKey: 'lastOut', header: 'Out', cell: ({ getValue }) => time(getValue() as string) },
    { accessorKey: 'onDutyS', header: 'On duty', cell: ({ getValue }) => ((getValue() as number) ? duration(getValue() as number) : '—') },
    { accessorKey: 'distanceM', header: 'Km', cell: ({ row }) => <span className="tabular-nums">{kmNum(row.original.distanceM)}{row.original.estimatedDistanceM > 0 && <span className="text-xs text-ink-3"> +{kmNum(row.original.estimatedDistanceM)} est.</span>}</span> },
    { accessorKey: 'visits', header: 'Visits' },
    { accessorKey: 'alerts', header: 'Alerts', cell: ({ getValue }) => ((getValue() as number) ? <Badge tone="crit">{getValue() as number}</Badge> : '0') },
  ], []);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Days worked" value={num(worked.length)} sub={`of ${items.length} employee-days`} />
        <Stat label="Total km" value={kmNum(items.reduce((a, i) => a + i.distanceM, 0))} sub="GPS distance" />
        <Stat label="Visits" value={num(items.reduce((a, i) => a + i.visits, 0))} />
        <Stat label="Alerts" value={num(items.reduce((a, i) => a + i.alerts, 0))} accent="var(--crit)" />
      </div>
      <ChartCard title="Km per day" caption="All selected employees combined" table={{ headers: ['Day', 'Km'], rows: byDate.map((d) => [d.name, d.value]) }}>
        {byDate.length ? <TimeArea data={byDate} unit="km" /> : emptyRows}
      </ChartCard>
      <DataTable data={items} columns={cols} empty={emptyRows} footer={<span>{items.length} rows</span>} />
    </>
  );
}

const ATT_KEYS = [
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
  { key: 'halfDay', label: 'Half day' },
  { key: 'absent', label: 'Absent' },
] as const;

function Attendance({ rows, days }: { rows: AttRow[]; days: number }) {
  const tot = (k: keyof Totals) => rows.reduce((a, r) => a + r.totals[k], 0);
  const possible = rows.length * days || 1;
  const chart = rows.map((r) => ({ name: r.name, present: r.totals.present - r.totals.late, late: r.totals.late, halfDay: r.totals.halfDay, absent: r.totals.absent }));
  const cols = useMemo<Array<ColumnDef<AttRow, unknown>>>(() => [
    { accessorKey: 'name', header: 'Employee', cell: ({ row }) => <span><span className="font-medium">{row.original.name}</span> <span className="text-xs text-ink-3">{row.original.employeeCode}</span></span> },
    { accessorKey: 'team', header: 'Team', cell: ({ getValue }) => (getValue() as string) || '—' },
    { id: 'present', header: 'Present', accessorFn: (r) => r.totals.present },
    { id: 'late', header: 'Late', accessorFn: (r) => r.totals.late },
    { id: 'half', header: 'Half day', accessorFn: (r) => r.totals.halfDay },
    { id: 'absent', header: 'Absent', accessorFn: (r) => r.totals.absent, cell: ({ getValue }) => ((getValue() as number) ? <Badge tone="crit">{getValue() as number}</Badge> : '0') },
    { id: 'auto', header: 'Auto punch-out', accessorFn: (r) => r.totals.autoPunchOut },
    { id: 'km', header: 'Km', accessorFn: (r) => r.totals.distanceM, cell: ({ getValue }) => kmNum(getValue() as number) },
  ], []);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Attendance rate" value={`${Math.round((tot('present') / possible) * 100)}%`} sub={`${tot('present')} present days`} />
        <Stat label="Late arrivals" value={num(tot('late'))} accent="var(--warn)" />
        <Stat label="Half days" value={num(tot('halfDay'))} />
        <Stat label="Absences" value={num(tot('absent'))} accent="var(--crit)" />
      </div>
      <ChartCard title="Days by attendance status" caption="Present excludes late days, so each bar adds up to the days counted" table={{ headers: ['Employee', 'Present', 'Late', 'Half day', 'Absent'], rows: chart.map((c) => [c.name, c.present, c.late, c.halfDay, c.absent]) }}>
        {rows.length ? (
          <ResponsiveContainer width="100%" height={Math.max(180, rows.length * 32 + 50)}>
            <BarChart data={chart} layout="vertical" margin={{ left: 0, right: 16 }} barCategoryGap={8}>
              <CartesianGrid horizontal={false} stroke="var(--line)" />
              <XAxis type="number" allowDecimals={false} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} stroke="var(--line)" />
              <YAxis type="category" dataKey="name" width={110} tick={{ fill: 'var(--ink-2)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: 'var(--accent-soft)' }} contentStyle={{ background: 'var(--raised)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12 }} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              {ATT_KEYS.map((k, i) => <Bar key={k.key} dataKey={k.key} name={k.label} stackId="a" fill={seriesColor(i)} stroke="var(--raised)" strokeWidth={1} maxBarSize={18} animationDuration={300} />)}
            </BarChart>
          </ResponsiveContainer>
        ) : emptyRows}
      </ChartCard>
      <DataTable data={rows} columns={cols} empty={emptyRows} footer={<span>{rows.length} employees across {days} days</span>} />
    </>
  );
}

function Distance({ rows, byDay }: { rows: DistRow[]; byDay: Array<{ date: string; distanceM: number }> }) {
  const sum = (k: keyof DistRow) => rows.reduce((a, r) => a + (r[k] as number), 0);
  const top = [...rows].sort((a, b) => b.distanceM - a.distanceM).filter((r) => r.distanceM > 0).slice(0, 12).map((r) => ({ name: r.name, value: Number(kmNum(r.distanceM)), id: r.employeeId }));
  const cols = useMemo<Array<ColumnDef<DistRow, unknown>>>(() => [
    { accessorKey: 'name', header: 'Employee', cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: 'sessions', header: 'Sessions' },
    { accessorKey: 'distanceM', header: 'Km (GPS)', cell: ({ getValue }) => kmNum(getValue() as number) },
    { accessorKey: 'estimatedDistanceM', header: 'Estimated km', cell: ({ getValue }) => kmNum(getValue() as number) },
    { accessorKey: 'movingTimeS', header: 'Moving', cell: ({ getValue }) => duration(getValue() as number) },
    { accessorKey: 'stoppedTimeS', header: 'Stopped', cell: ({ getValue }) => duration(getValue() as number) },
    { accessorKey: 'gaps', header: 'Signal gaps', cell: ({ getValue }) => ((getValue() as number) ? <Badge tone="warn">{getValue() as number}</Badge> : '0') },
  ], []);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total km" value={kmNum(sum('distanceM'))} sub={`+${kmNum(sum('estimatedDistanceM'))} km estimated over gaps`} />
        <Stat label="Moving time" value={duration(sum('movingTimeS'))} />
        <Stat label="Stopped time" value={duration(sum('stoppedTimeS'))} />
        <Stat label="Signal gaps" value={num(sum('gaps'))} accent="var(--warn)" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Km per day" table={{ headers: ['Day', 'Km'], rows: byDay.map((d) => [d.date, kmNum(d.distanceM)]) }}>
          <TimeArea data={byDay.map((d) => ({ name: dayShort(d.date), value: Number(kmNum(d.distanceM)) }))} unit="km" />
        </ChartCard>
        <ChartCard title="Who covered the most ground" caption="Top 12 by GPS km" table={{ headers: ['Employee', 'Km'], rows: top.map((t) => [t.name, t.value]) }}>
          {top.length ? <HBar data={top} unit="km" /> : emptyRows}
        </ChartCard>
      </div>
      <DataTable data={rows} columns={cols} empty={emptyRows} footer={<span>{rows.length} employees</span>} />
    </>
  );
}

function Visits({ rows, byOutcome }: { rows: VisitRow[]; byOutcome: Record<string, number> }) {
  const total = rows.reduce((a, r) => a + r.visits, 0);
  const flagged = rows.reduce((a, r) => a + r.flagged, 0);
  const outcomes = Object.entries(byOutcome).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ name: humanize(k), value: v }));
  const top = [...rows].filter((r) => r.visits).sort((a, b) => b.visits - a.visits).slice(0, 12).map((r) => ({ name: r.name, value: r.visits, id: r.employeeId }));
  const cols = useMemo<Array<ColumnDef<VisitRow, unknown>>>(() => [
    { accessorKey: 'name', header: 'Employee', cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    { accessorKey: 'visits', header: 'Visits' },
    { accessorKey: 'flagged', header: 'Flagged', cell: ({ getValue }) => ((getValue() as number) ? <Badge tone="crit">{getValue() as number}</Badge> : '0') },
    { accessorKey: 'avgDurationS', header: 'Avg length', cell: ({ getValue }) => ((getValue() as number) ? duration(getValue() as number) : '—') },
    { id: 'outcomes', header: 'Outcomes', cell: ({ row }) => <div className="flex flex-wrap gap-1">{Object.entries(row.original.outcomes).map(([k, v]) => <Badge key={k}>{humanize(k)} {v}</Badge>)}</div> },
  ], []);
  const withVisits = rows.filter((r) => r.visits);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Visits" value={num(total)} />
        <Stat label="Flagged" value={num(flagged)} sub={total ? `${Math.round((flagged / total) * 100)}% of visits` : undefined} accent="var(--crit)" />
        <Stat label="Avg length" value={withVisits.length ? duration(Math.round(withVisits.reduce((a, r) => a + r.avgDurationS * r.visits, 0) / Math.max(1, total))) : '—'} />
        <Stat label="Orders" value={num(byOutcome.ORDER ?? 0)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Outcomes" table={{ headers: ['Outcome', 'Visits'], rows: outcomes.map((o) => [o.name, o.value]) }}>{outcomes.length ? <Donut data={outcomes} /> : emptyRows}</ChartCard>
        <ChartCard title="Visits by employee" caption="Top 12" table={{ headers: ['Employee', 'Visits'], rows: top.map((t) => [t.name, t.value]) }}>{top.length ? <HBar data={top} unit="visits" /> : emptyRows}</ChartCard>
      </div>
      <DataTable data={rows} columns={cols} empty={emptyRows} footer={<span>{rows.length} employees</span>} />
    </>
  );
}
