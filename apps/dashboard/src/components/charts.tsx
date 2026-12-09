import { animate, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { num } from '@/lib/format';

export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'];
export const seriesColor = (i: number) => (document.documentElement.classList.contains('dark') ? SERIES_DARK : SERIES)[i % 8];

export function CountUp({ value, format = num }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const prev = useRef(0);
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (!inView) return;
    if (reduce) return setShown(value);
    const c = animate(prev.current, value, { duration: 0.3, ease: [0.16, 1, 0.3, 1], onUpdate: setShown });
    prev.current = value;
    return () => c.stop();
  }, [value, inView, reduce]);
  return <span ref={ref}>{format(shown)}</span>;
}

const axis = { stroke: 'var(--ink-3)', fontSize: 11, tickLine: false, axisLine: { stroke: 'var(--line-strong)' } };

function TipBox({ active, payload, label, unit, labelFmt }: { active?: boolean; payload?: Array<{ value: number; name: string; color?: string; payload: Record<string, unknown> }>; label?: string; unit?: string; labelFmt?: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="panel px-3 py-2 text-xs">
      <p className="mb-1 font-medium text-ink">{labelFmt ? labelFmt(String(label ?? payload[0].payload.name ?? '')) : String(label ?? payload[0].payload.name ?? '')}</p>
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-ink-2">
          {p.color && <span className="size-2 rounded-full" style={{ background: p.color }} />}
          <span className="font-semibold text-ink">{num(p.value)}{unit ? ' ' + unit : ''}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartCard({ title, caption, children, table }: { title: string; caption?: string; children: ReactNode; table?: { headers: string[]; rows: Array<Array<string | number>> } }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="panel flex flex-col p-5" aria-label={title}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{title}</h2>
          {caption && <p className="text-xs text-ink-3">{caption}</p>}
        </div>
        {table && (
          <button onClick={() => setAsTable(!asTable)} className="cursor-pointer text-xs text-accent hover:underline" aria-pressed={asTable}>
            {asTable ? 'Show chart' : 'Show table'}
          </button>
        )}
      </div>
      {asTable && table ? (
        <div className="max-h-64 overflow-auto rounded-md border border-line">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface text-left text-xs text-ink-3">
              <tr>{table.headers.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="hairline">
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="px-3 py-1.5">{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="min-h-56 flex-1">{children}</div>
      )}
    </section>
  );
}

export function HBar({ data, unit, color = 'var(--accent)', onClick }: { data: Array<{ name: string; value: number; id?: string }>; unit?: string; color?: string; onClick?: (id: string) => void }) {
  const h = Math.max(160, data.length * 30 + 20);
  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={data} layout="vertical" margin={{ left: 0, right: 16, top: 0, bottom: 0 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke="var(--line)" />
        <XAxis type="number" {...axis} />
        <YAxis type="category" dataKey="name" width={110} {...axis} axisLine={false} />
        <Tooltip cursor={{ fill: 'var(--accent-soft)' }} content={<TipBox unit={unit} />} />
        <Bar dataKey="value" fill={color} radius={[0, 4, 4, 0]} maxBarSize={18} onClick={(d: { id?: string }) => d.id && onClick?.(d.id)} cursor={onClick ? 'pointer' : undefined} animationDuration={300} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function TimeArea({ data, unit }: { data: Array<{ name: string; value: number }>; unit?: string }) {
  return (
    <ResponsiveContainer width="100%" height={224}>
      <AreaChart data={data} margin={{ left: -16, right: 8, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="var(--line)" />
        <XAxis dataKey="name" {...axis} interval="preserveStartEnd" minTickGap={24} />
        <YAxis allowDecimals={false} {...axis} axisLine={false} />
        <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} content={<TipBox unit={unit} />} />
        <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2} fill="url(#area-fill)" animationDuration={300} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--raised)' }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function Donut({ data }: { data: Array<{ name: string; value: number }> }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-6">
      <div className="relative size-44">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="100%" paddingAngle={2} stroke="var(--raised)" strokeWidth={2} animationDuration={300} onMouseEnter={(_, i) => setHover(i)} onMouseLeave={() => setHover(null)}>
              {data.map((_, i) => (
                <Cell key={i} fill={seriesColor(i)} opacity={hover === null || hover === i ? 1 : 0.35} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-2xl font-semibold">{hover !== null ? data[hover].value : total}</p>
            <p className="text-xs text-ink-3">{hover !== null ? data[hover].name : 'total'}</p>
          </div>
        </div>
      </div>
      <ul className="space-y-1.5 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <span className="size-2.5 rounded-sm" style={{ background: seriesColor(i) }} />
            <span className="text-ink-2">{d.name}</span>
            <span className="font-semibold">{d.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
