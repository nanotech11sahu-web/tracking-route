import { AnimatePresence, motion } from 'framer-motion';
import { useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Count, EASE, Heading, Reveal, Tabs, Wrap } from './kit';

type View = 'visits' | 'funnel' | 'results' | 'travel';
type Team = 'all' | 'north' | 'south';

// Example figures for one week. Not real customer data.
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DATA = {
  north: { visits: [18, 24, 21, 29, 34, 14], orders: [7, 11, 9, 14, 18, 6], km: [62, 71, 66, 80, 88, 40], results: [65, 31, 27, 17], team: 4 },
  south: { visits: [13, 17, 15, 22, 26, 10], orders: [5, 6, 7, 10, 12, 4], km: [48, 55, 50, 67, 72, 31], results: [44, 24, 23, 12], team: 3 },
};
const RESULTS = [
  { name: 'Order taken', color: '#008a6a' },
  { name: 'Follow-up set', color: '#257de0' },
  { name: 'Owner not available', color: '#d18b00' },
  { name: 'Not interested', color: '#c4373a' },
];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const add = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
const pick = (t: Team) =>
  t === 'all'
    ? { visits: add(DATA.north.visits, DATA.south.visits), orders: add(DATA.north.orders, DATA.south.orders), km: add(DATA.north.km, DATA.south.km), results: add(DATA.north.results, DATA.south.results), team: 7 }
    : DATA[t];

const tip = { contentStyle: { borderRadius: 10, border: '1px solid #d8e3e4', fontSize: 13 }, cursor: { fill: 'rgba(0,138,106,0.08)' } };
const axis = { tickLine: false, axisLine: false, fontSize: 12, stroke: '#4a5763' } as const;

function Legend({ items }: { items: Array<[string, string]> }) {
  return (
    <ul className="mb-3 flex flex-wrap gap-4 text-sm text-ink-2">
      {items.map(([n, c]) => <li key={n} className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: c }} />{n}</li>)}
    </ul>
  );
}

function Chart({ view, team }: { view: View; team: Team }) {
  const d = pick(team);
  const rows = DAYS.map((day, i) => ({ day, Visits: d.visits[i], Orders: d.orders[i], Kilometres: d.km[i] }));

  if (view === 'visits')
    return (
      <>
        <Legend items={[['Visits', '#008a6a'], ['Orders', '#d18b00']]} />
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={rows} margin={{ left: -20 }} barGap={2}>
            <CartesianGrid vertical={false} stroke="#d8e3e4" />
            <XAxis dataKey="day" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip} />
            <Bar dataKey="Visits" fill="#008a6a" radius={[4, 4, 0, 0]} />
            <Bar dataKey="Orders" fill="#d18b00" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </>
    );

  if (view === 'travel')
    return (
      <>
        <Legend items={[['Kilometres', '#008a6a']]} />
        <ResponsiveContainer width="100%" height={300}>
          <AreaChart data={rows} margin={{ left: -20, right: 8 }}>
            <CartesianGrid vertical={false} stroke="#d8e3e4" />
            <XAxis dataKey="day" {...axis} />
            <YAxis {...axis} />
            <Tooltip {...tip} />
            <Area type="monotone" dataKey="Kilometres" stroke="#008a6a" strokeWidth={2} fill="#008a6a" fillOpacity={0.14} activeDot={{ r: 6 }} />
          </AreaChart>
        </ResponsiveContainer>
      </>
    );

  if (view === 'results') {
    const slices = RESULTS.map((r, i) => ({ ...r, value: d.results[i] }));
    const total = sum(d.results);
    return (
      <div className="grid items-center gap-4 sm:grid-cols-2">
        <ResponsiveContainer width="100%" height={260}>
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none">
              {slices.map((s) => <Cell key={s.name} fill={s.color} />)}
            </Pie>
            <Tooltip {...tip} />
          </PieChart>
        </ResponsiveContainer>
        <ul className="grid gap-3">
          {slices.map((s) => (
            <li key={s.name} className="flex items-center justify-between gap-3 border-b border-edge pb-2">
              <span className="flex items-center gap-2"><span className="size-3 rounded-sm" style={{ background: s.color }} />{s.name}</span>
              <b className="font-semibold tabular-nums">{s.value} <span className="font-normal text-ink-2">({Math.round((s.value / total) * 100)}%)</span></b>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const visits = sum(d.visits);
  const stages: Array<[string, number]> = [['Shop visits', visits], ['Owner met', Math.round(visits * 0.74)], ['Interested', Math.round(visits * 0.58)], ['Order taken', sum(d.orders)]];
  return (
    <ul className="grid gap-4 py-4">
      {stages.map(([name, v], i) => (
        <li key={name}>
          <div className="mb-1 flex justify-between text-sm"><span>{name}</span><b className="font-semibold tabular-nums">{v} ({Math.round((v / visits) * 100)}%)</b></div>
          <div className="h-10 rounded-lg bg-mist">
            <motion.div className="h-full rounded-lg bg-[#008a6a]" initial={{ width: 0 }} animate={{ width: `${(v / visits) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.08, ease: EASE }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Reports() {
  const [view, setView] = useState<View>('visits');
  const [team, setTeam] = useState<Team>('all');
  const d = pick(team);
  const stats: Array<[string, number, string]> = [
    ['Shop visits', sum(d.visits), ''],
    ['Orders', sum(d.orders), ''],
    ['Order rate', (sum(d.orders) / sum(d.visits)) * 100, '%'],
    ['Km per person', sum(d.km) / d.team, ' km'],
  ];
  return (
    <section id="reports" className="bg-mist py-16 md:py-24">
      <Wrap>
        <Heading title="Reports you can read in a glance" sub="Nine report pages in the dashboard. Try four of them here: change the report or the team and the graphs follow." />
        <Reveal className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs label="Report" value={view} onChange={setView} options={[{ value: 'visits', label: 'Visits' }, { value: 'funnel', label: 'Sales funnel' }, { value: 'results', label: 'Results' }, { value: 'travel', label: 'Travel' }]} />
            <Tabs label="Team" value={team} onChange={setTeam} options={[{ value: 'all', label: 'All teams' }, { value: 'north', label: 'North' }, { value: 'south', label: 'South' }]} />
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
            <dl className="grid grid-cols-2 gap-4 lg:grid-cols-1">
              {stats.map(([k, v, unit]) => (
                <div key={k} className="rounded-2xl border border-edge bg-white p-4">
                  <dt className="text-sm text-ink-2">{k}</dt>
                  <dd className="text-3xl font-semibold"><Count value={v} />{unit}</dd>
                </div>
              ))}
            </dl>
            <div className="min-w-0 rounded-2xl border border-edge bg-white p-4 md:p-6">
              <AnimatePresence mode="wait">
                <motion.div key={view} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE }}>
                  <Chart view={view} team={team} />
                </motion.div>
              </AnimatePresence>
              <details className="mt-4 text-sm">
                <summary className="flex min-h-11 items-center font-medium text-teal">Show the numbers</summary>
                <div className="overflow-x-auto">
                  <table className="w-full tabular-nums">
                    <thead><tr className="text-left text-ink-2">{['Day', 'Visits', 'Orders', 'Kilometres'].map((h) => <th key={h} className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
                    <tbody>{DAYS.map((day, i) => <tr key={day} className="border-t border-edge">{[day, d.visits[i], d.orders[i], d.km[i]].map((c, k) => <td key={k} className="py-2 pr-4">{c}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              </details>
            </div>
          </div>
          <p className="mt-3 text-sm text-ink-2">Example figures for one week.</p>
        </Reveal>
      </Wrap>
    </section>
  );
}
