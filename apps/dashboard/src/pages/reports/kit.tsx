import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { api, qs } from '@/lib/api';
import { dayShort, istToday, num, shiftDay } from '@/lib/format';
import { useLive } from '@/stores/live';
import { seriesColor } from '@/components/charts';
import { Button, Empty, ErrorState, Input, Select, Skeleton, cx } from '@/components/ui';
import { BarChart3 } from 'lucide-react';

export type Filters = { from: string; to: string; team: string; employeeId: string };
export type Data = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const PRESETS = [
  { label: '7 days', from: () => shiftDay(istToday(), -6) },
  { label: '30 days', from: () => shiftDay(istToday(), -29) },
  { label: 'This month', from: () => istToday().slice(0, 8) + '01' },
  { label: '90 days', from: () => shiftDay(istToday(), -89) },
];

export function useReport(page: string) {
  const [f, setF] = useState<Filters>({ from: shiftDay(istToday(), -29), to: istToday(), team: '', employeeId: '' });
  const q = useQuery({ queryKey: ['analytics', page, f], queryFn: () => api.get<Data>(`/admin/analytics/${page}` + qs(f)), placeholderData: (p) => p });
  return { f, setF, q };
}

export function FilterBar({ f, setF, busy }: { f: Filters; setF: (f: Filters) => void; busy?: boolean }) {
  const live = useLive((s) => s.employees);
  const people = Object.values(live).sort((a, b) => a.name.localeCompare(b.name));
  const teams = [...new Set(people.map((e) => e.team).filter(Boolean))] as string[];
  return (
    <div className="sticky top-0 z-20 -mx-4 mb-5 flex flex-wrap items-center gap-2 bg-canvas/90 px-4 py-2 backdrop-blur sm:-mx-8 sm:px-8">
      <div className="flex gap-1">
        {PRESETS.map((p) => (
          <Button key={p.label} size="sm" variant={f.from === p.from() && f.to === istToday() ? 'primary' : 'quiet'} onClick={() => setF({ ...f, from: p.from(), to: istToday() })}>{p.label}</Button>
        ))}
      </div>
      <Input type="date" value={f.from} max={f.to} onChange={(e) => setF({ ...f, from: e.target.value })} aria-label="From" className="h-9 w-auto" />
      <span className="text-ink-3">to</span>
      <Input type="date" value={f.to} min={f.from} max={istToday()} onChange={(e) => setF({ ...f, to: e.target.value })} aria-label="To" className="h-9 w-auto" />
      <Select value={f.team} onChange={(e) => setF({ ...f, team: e.target.value })} aria-label="Team" className="h-9 w-auto"><option value="">All teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</Select>
      <Select value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })} aria-label="Employee" className="h-9 w-auto"><option value="">Everyone</option>{people.map((p) => <option key={p.employeeId} value={p.employeeId}>{p.name}</option>)}</Select>
      {busy && <span className="text-xs text-ink-3">Updating…</span>}
    </div>
  );
}

export function Body({ q, children }: { q: { isLoading: boolean; isError: boolean; error: unknown; data?: Data; refetch: () => unknown }; children: (d: Data) => ReactNode }) {
  if (q.isError && !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-64" />)}</div>;
  return <>{children(q.data)}</>;
}

export const Grid = ({ cols = 2, children }: { cols?: 1 | 2 | 3; children: ReactNode }) => (
  <div className={cx('mb-4 grid gap-4', cols === 2 && 'lg:grid-cols-2', cols === 3 && 'lg:grid-cols-3')}>{children}</div>
);

export function Kpi({ label, value, prev, unit = '', invert, format = num }: { label: string; value: number; prev?: number; unit?: string; invert?: boolean; format?: (n: number) => string }) {
  const diff = prev === undefined ? null : prev === 0 ? (value === 0 ? 0 : 100) : ((value - prev) / Math.abs(prev)) * 100;
  const good = diff === null || diff === 0 ? null : (diff > 0) !== !!invert;
  return (
    <div className="panel flex flex-col gap-1 p-4">
      <span className="text-sm text-ink-2">{label}</span>
      <span className="text-2xl font-semibold tracking-tight">{format(value)}{unit}</span>
      {diff !== null && (
        <span className={cx('flex items-center gap-1 text-xs', good === null ? 'text-ink-3' : good ? 'text-moving' : 'text-crit')}>
          {diff > 0 ? <ArrowUp className="size-3" /> : diff < 0 ? <ArrowDown className="size-3" /> : null}
          {Math.abs(Math.round(diff))}% vs previous period
        </span>
      )}
    </div>
  );
}

export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">{children}</div>;
}

export function Card({ title, caption, children, tall }: { title: string; caption?: string; children: ReactNode; tall?: boolean }) {
  return (
    <section className={cx('panel flex flex-col p-5', tall && 'lg:col-span-2')} aria-label={title}>
      <div className="mb-3">
        <h2 className="font-semibold">{title}</h2>
        {caption && <p className="text-xs text-ink-3">{caption}</p>}
      </div>
      <div className="min-h-48 flex-1">{children}</div>
    </section>
  );
}

export const NoData = ({ text = 'Nothing to show for these dates and filters.' }: { text?: string }) => (
  <div className="grid h-48 place-items-center text-center text-sm text-ink-3"><div><BarChart3 className="mx-auto mb-2 size-6 opacity-50" aria-hidden />{text}</div></div>
);

const axis = { stroke: 'var(--ink-3)', fontSize: 11, tickLine: false, axisLine: { stroke: 'var(--line-strong)' } };
const gridStroke = 'var(--line)';

function Tip({ active, payload, label, xFmt, unit }: { active?: boolean; payload?: Array<{ name: string; value: number; color?: string; fill?: string }>; label?: string | number; xFmt?: (v: string) => string; unit?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="panel px-3 py-2 text-xs">
      <p className="mb-1 font-medium">{xFmt ? xFmt(String(label)) : String(label)}</p>
      {payload.map((p, i) => (
        <p key={i} className="flex items-center gap-2 text-ink-2">
          <span className="size-2 rounded-full" style={{ background: p.color ?? p.fill }} />{p.name}: <span className="font-semibold text-ink">{typeof p.value === 'number' && Number.isInteger(p.value) ? num(p.value) : p.value}{unit ?? ''}</span>
        </p>
      ))}
    </div>
  );
}

export interface Series { key: string; name: string; color?: string }
export const dayTick = (d: string) => (d.length === 10 ? dayShort(d + 'T12:00:00+05:30') : d);
export const hourTick = (h: number | string) => `${Number(h) % 12 || 12}${Number(h) < 12 ? 'a' : 'p'}`;

export function Bars({ data, x, series, stacked, horizontal, height, xFmt, unit, colors, onBar }: { data: Data[]; x: string; series: Series[]; stacked?: boolean; horizontal?: boolean; height?: number; xFmt?: (v: string) => string; unit?: string; colors?: (row: Data) => string; onBar?: (row: Data) => void }) {
  if (!data.length) return <NoData />;
  const h = height ?? (horizontal ? Math.max(200, data.length * 28 + 40) : 260);
  const many = series.length > 1;
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ left: horizontal ? 0 : -12, right: 12, top: 4, bottom: 0 }} barCategoryGap={horizontal ? 6 : '20%'}>
        <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke={gridStroke} />
        {horizontal ? <XAxis type="number" {...axis} allowDecimals={false} /> : <XAxis dataKey={x} {...axis} tickFormatter={xFmt} interval="preserveStartEnd" minTickGap={14} />}
        {horizontal ? <YAxis type="category" dataKey={x} width={120} {...axis} axisLine={false} tickFormatter={xFmt} interval={0} /> : <YAxis {...axis} axisLine={false} allowDecimals={false} />}
        <Tooltip cursor={{ fill: 'var(--accent-soft)' }} content={<Tip xFmt={xFmt} unit={unit} />} />
        {many && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s, i) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? seriesColor(i)} stackId={stacked ? 'a' : undefined} radius={stacked ? 0 : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={28}
            onClick={onBar ? (d: Data) => onBar(d as Data) : undefined} cursor={onBar ? 'pointer' : undefined} animationDuration={300}>
            {colors && data.map((row, j) => <Cell key={j} fill={colors(row)} />)}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export function Lines({ data, x, series, height = 260, xFmt, area, unit }: { data: Data[]; x: string; series: Series[]; height?: number; xFmt?: (v: string) => string; area?: boolean; unit?: string }) {
  if (!data.length) return <NoData />;
  const Chart = area ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <Chart data={data} margin={{ left: -12, right: 12, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey={x} {...axis} tickFormatter={xFmt} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...axis} axisLine={false} allowDecimals={false} />
        <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} content={<Tip xFmt={xFmt} unit={unit} />} />
        {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />}
        {series.map((s, i) => area
          ? <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? seriesColor(i)} fill={s.color ?? seriesColor(i)} fillOpacity={0.15} strokeWidth={2} animationDuration={300} />
          : <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? seriesColor(i)} strokeWidth={2} dot={false} activeDot={{ r: 4 }} animationDuration={300} />)}
      </Chart>
    </ResponsiveContainer>
  );
}

/** A bar series with a line on top, for example visits (bars) and conversion % (line on the same scale unit). */
export function Combo({ data, x, bars, line, height = 260, xFmt }: { data: Data[]; x: string; bars: Series[]; line: Series; height?: number; xFmt?: (v: string) => string }) {
  if (!data.length) return <NoData />;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ left: -12, right: 0, top: 8, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={gridStroke} />
        <XAxis dataKey={x} {...axis} tickFormatter={xFmt} interval="preserveStartEnd" minTickGap={14} />
        <YAxis yAxisId="l" {...axis} axisLine={false} allowDecimals={false} />
        <YAxis yAxisId="r" orientation="right" {...axis} axisLine={false} unit="%" />
        <Tooltip content={<Tip xFmt={xFmt} />} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        {bars.map((s, i) => <Bar key={s.key} yAxisId="l" dataKey={s.key} name={s.name} fill={s.color ?? seriesColor(i)} radius={[4, 4, 0, 0]} maxBarSize={26} animationDuration={300} />)}
        <Line yAxisId="r" type="monotone" dataKey={line.key} name={line.name} stroke={line.color ?? seriesColor(bars.length)} strokeWidth={2} dot={{ r: 3 }} animationDuration={300} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function RadarCompare({ axes, a, b, aName, bName }: { axes: Array<{ key: string; label: string }>; a: Record<string, number>; b: Record<string, number>; aName: string; bName: string }) {
  const data = axes.map((x) => ({ axis: x.label, a: a[x.key] ?? 0, b: b[x.key] ?? 0 }));
  return (
    <ResponsiveContainer width="100%" height={300}>
      <RadarChart data={data} outerRadius="72%">
        <PolarGrid stroke={gridStroke} />
        <PolarAngleAxis dataKey="axis" tick={{ fontSize: 11, fill: 'var(--ink-2)' }} />
        <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
        <Radar name={bName} dataKey="b" stroke={seriesColor(1)} fill={seriesColor(1)} fillOpacity={0.12} />
        <Radar name={aName} dataKey="a" stroke={seriesColor(0)} fill={seriesColor(0)} fillOpacity={0.25} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
        <Tooltip content={<Tip />} />
      </RadarChart>
    </ResponsiveContainer>
  );
}

/** Rows × columns heat grid. `value` returns a number; darker means more. */
export function Heat({ rows, cols, value, rowLabel, colLabel, format = num, cell = 28 }: { rows: Array<string | number>; cols: Array<string | number>; value: (r: string | number, c: string | number) => number; rowLabel?: (r: string | number) => string; colLabel?: (c: string | number) => string; format?: (n: number) => string; cell?: number }) {
  const max = Math.max(1, ...rows.flatMap((r) => cols.map((c) => value(r, c))));
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid gap-[3px] text-[11px] text-ink-3" style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(${cell}px, 1fr))`, minWidth: '100%' }}>
        <span />
        {cols.map((c) => <span key={c} className="truncate text-center" title={String(colLabel?.(c) ?? c)}>{colLabel?.(c) ?? c}</span>)}
        {rows.map((r) => (
          <HeatRow key={r} label={rowLabel?.(r) ?? String(r)}>
            {cols.map((c) => {
              const v = value(r, c);
              return <span key={c} title={`${rowLabel?.(r) ?? r} · ${colLabel?.(c) ?? c}: ${format(v)}`} className="grid h-7 place-items-center rounded text-[10px]" style={{ background: v ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (v / max) * 78)}%, transparent)` : 'var(--surface)', color: v / max > 0.55 ? '#fff' : 'var(--ink-2)' }}>{v ? format(v) : ''}</span>;
            })}
          </HeatRow>
        ))}
      </div>
    </div>
  );
}
const HeatRow = ({ label, children }: { label: string; children: ReactNode }) => <><span className="truncate pr-2 text-right leading-7" title={label}>{label}</span>{children}</>;

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function FunnelBars({ steps }: { steps: Array<{ stage: string; value: number }> }) {
  const top = Math.max(1, steps[0]?.value ?? 1);
  return (
    <div className="flex flex-col items-center gap-1.5 py-2">
      {steps.map((s, i) => (
        <div key={s.stage} className="flex h-10 items-center justify-center rounded text-sm font-medium text-white" style={{ width: `${Math.max(16, (s.value / top) * 100)}%`, minWidth: 130, background: seriesColor(0), opacity: 1 - i * 0.18 }}>
          {s.stage} · {num(s.value)}{i > 0 && steps[i - 1].value ? ` (${Math.round((s.value / steps[i - 1].value) * 100)}%)` : ''}
        </div>
      ))}
    </div>
  );
}

export function Boxes({ rows, unit }: { rows: Array<{ name: string; min: number; q1: number; median: number; q3: number; max: number }>; unit: string }) {
  const max = Math.max(1, ...rows.map((r) => r.max));
  const pos = (v: number) => `${(v / max) * 100}%`;
  if (!rows.length) return <NoData />;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[110px_1fr] items-center gap-3 text-xs">
          <span className="truncate text-right text-ink-2" title={r.name}>{r.name}</span>
          <div className="relative h-5" title={`${r.name}: min ${r.min}, middle half ${r.q1}–${r.q3}, median ${r.median}, max ${r.max} ${unit}`}>
            <span className="absolute top-1/2 h-px bg-line-strong" style={{ left: pos(r.min), width: `calc(${pos(r.max)} - ${pos(r.min)})` }} />
            <span className="absolute top-0.5 h-4 rounded-sm" style={{ left: pos(r.q1), width: `max(3px, calc(${pos(r.q3)} - ${pos(r.q1)}))`, background: 'var(--accent-soft)', border: '1px solid var(--accent)' }} />
            <span className="absolute top-0 h-5 w-0.5 bg-accent" style={{ left: pos(r.median) }} />
          </div>
        </li>
      ))}
      <li className="grid grid-cols-[110px_1fr] gap-3 text-[11px] text-ink-3"><span /><span>Line = lowest to highest, box = middle half, bar = median ({unit})</span></li>
    </ul>
  );
}

export function BubbleMap({ points }: { points: Array<{ lat: number; lng: number; visits: number; orders: number }> }) {
  const data = useMemo(() => points.map((p) => ({ x: p.lng, y: p.lat, z: p.visits, orders: p.orders })), [points]);
  if (!data.length) return <NoData text="No visit locations in this period." />;
  return (
    <ResponsiveContainer width="100%" height={320}>
      <ScatterChart margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <CartesianGrid stroke={gridStroke} />
        <XAxis type="number" dataKey="x" hide domain={['dataMin', 'dataMax']} />
        <YAxis type="number" dataKey="y" hide domain={['dataMin', 'dataMax']} />
        <ZAxis type="number" dataKey="z" range={[40, 600]} />
        <Tooltip content={({ payload }) => (payload?.length ? <div className="panel px-3 py-2 text-xs">{payload[0].payload.z} visits · {payload[0].payload.orders} orders</div> : null)} />
        <Scatter data={data} fill="var(--accent)" fillOpacity={0.45} stroke="var(--accent)" />
      </ScatterChart>
    </ResponsiveContainer>
  );
}

export function SimpleTable({ headers, rows, empty = 'Nothing to list.' }: { headers: string[]; rows: Array<Array<ReactNode>>; empty?: string }) {
  const [open, setOpen] = useState(false);
  if (!rows.length) return <NoData text={empty} />;
  const shown = open ? rows : rows.slice(0, 8);
  return (
    <div>
      <div className="overflow-auto rounded-md border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-xs text-ink-3"><tr>{headers.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{shown.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-3 py-1.5">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
      {rows.length > 8 && <button onClick={() => setOpen(!open)} className="mt-2 cursor-pointer text-xs text-accent hover:underline">{open ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </div>
  );
}

export { Empty };
