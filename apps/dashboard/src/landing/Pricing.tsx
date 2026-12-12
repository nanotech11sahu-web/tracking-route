import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { contactLinks } from './contact';
import { Count, EASE, Heading, Reveal, rupees, Tabs, Wrap } from './kit';

// One monthly price covers the first 10 employees. Each extra employee costs less the further up the team goes.
const INCLUDED = 10;
const BASE = { starter: 99, pro: 199 };
const BANDS = [
  { from: 11, to: 25, starter: 9, pro: 18 },
  { from: 26, to: 50, starter: 8, pro: 16 },
  { from: 51, to: 100, starter: 7, pro: 14 },
  { from: 101, to: null, starter: 6, pro: 12 },
];
type Plan = 'starter' | 'pro';
const total = (n: number, plan: Plan) =>
  BANDS.reduce((sum, b) => sum + Math.max(0, Math.min(n, b.to ?? n) - b.from + 1) * b[plan], BASE[plan]);
/** Index of the band the last employee falls in; -1 while the base price still covers everyone. */
const bandOf = (n: number) => BANDS.reduce((found, b, i) => (n >= b.from ? i : found), -1);
const perHead = (n: number, plan: Plan) => total(n, plan) / n;
const paise = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const clamp = (n: number) => Math.min(5000, Math.max(1, Math.floor(n) || 1));
const SLIDER_MAX = 200;

const PLANS = [
  { id: 'starter' as const, name: 'Starter', for: 'Attendance, tracking and shop visits', features: ['Selfie punch in and punch out', 'Live map and route history', 'Shop visits with photo and result', 'Shop list upload from Excel', 'Android app for employees'] },
  { id: 'pro' as const, name: 'Pro', for: 'Everything in Starter, plus management tools', features: ['All nine report pages with graphs', 'CSV and Excel downloads', 'Alerts for fake GPS and location off', 'Follow-up tracking', 'Manager logins limited to their team', 'Record of changes made by admins'] },
];

export default function Pricing() {
  const [users, setUsers] = useState(20);
  const [curve, setCurve] = useState<Plan>('pro');
  const [compare, setCompare] = useState(false);
  const i = bandOf(users);
  const next = BANDS[i + 1];
  const points = Array.from({ length: SLIDER_MAX - INCLUDED + 1 }, (_, k) => ({ team: k + INCLUDED, rate: Number(perHead(k + INCLUDED, curve).toFixed(2)) }));
  const onGraph = Math.min(SLIDER_MAX, Math.max(INCLUDED, users));
  const covered = users <= INCLUDED;

  return (
    <section id="pricing" className="py-16 md:py-24">
      <Wrap>
        <Heading title="The bigger your team, the less each person costs" sub="Starter is ₹99 a month and Pro is ₹199 a month for up to 10 field employees. Above 10, each extra employee costs less as your team grows." />

        <Reveal className="mt-10 grid gap-4 lg:grid-cols-[1fr_1.1fr]">
          <div className="rounded-2xl border border-edge bg-mist p-6">
            <label htmlFor="users" className="font-medium">How many field employees?</label>
            <div className="mt-3 flex items-center gap-3">
              <button type="button" aria-label="One fewer employee" onClick={() => setUsers((u) => clamp(u - 1))} className="grid size-12 shrink-0 place-items-center rounded-xl border border-edge bg-white"><Minus className="size-5" /></button>
              <input id="users" type="number" min={1} max={5000} inputMode="numeric" value={users} onChange={(e) => setUsers(clamp(Number(e.target.value)))} className="h-16 w-full min-w-0 rounded-xl border border-edge bg-white text-center text-4xl font-semibold tabular-nums" />
              <button type="button" aria-label="One more employee" onClick={() => setUsers((u) => clamp(u + 1))} className="grid size-12 shrink-0 place-items-center rounded-xl border border-edge bg-white"><Plus className="size-5" /></button>
            </div>
            <input type="range" min={1} max={SLIDER_MAX} value={Math.min(users, SLIDER_MAX)} aria-label="Team size" onChange={(e) => setUsers(Number(e.target.value))} className="mt-4 h-11 w-full" />
            <div className="flex flex-wrap gap-2">
              {[10, 25, 50, 100, 150].map((n) => (
                <button key={n} type="button" aria-pressed={users === n} onClick={() => setUsers(n)} className={`min-h-11 rounded-lg border px-4 text-sm font-medium ${users === n ? 'border-teal bg-teal text-white' : 'border-edge bg-white hover:border-teal'}`}>{n} people</button>
              ))}
            </div>
            <p className="mt-4 text-sm text-ink-2" aria-live="polite">
              {covered ? `The base price covers you, with room for ${INCLUDED - users} more.` : next ? `From employee ${next.from}, each extra one is ${rupees(next.starter)} on Starter.` : `Extra employees are at our lowest rate, ${rupees(BANDS[i].starter)} on Starter.`}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-edge p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium">Average cost per employee</p>
              <Tabs label="Plan on graph" value={curve} onChange={setCurve} options={[{ value: 'starter', label: 'Starter' }, { value: 'pro', label: 'Pro' }]} />
            </div>
            <div className="mt-4">
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={points} margin={{ left: -8, right: 12, top: 8 }} onClick={(e) => e?.activeLabel && setUsers(Number(e.activeLabel))}>
                  <CartesianGrid vertical={false} stroke="#d8e3e4" />
                  <XAxis dataKey="team" type="number" domain={[INCLUDED, SLIDER_MAX]} ticks={[10, 50, 100, 150, 200]} tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis domain={[0, curve === 'pro' ? 22 : 11]} tickFormatter={(v) => '₹' + v} tickLine={false} axisLine={false} fontSize={12} />
                  <Tooltip formatter={(v) => [paise(Number(v)), 'Per employee']} labelFormatter={(l) => `${l} employees`} contentStyle={{ borderRadius: 10, border: '1px solid #d8e3e4', fontSize: 13 }} />
                  <Area type="monotone" dataKey="rate" stroke="#0b6e75" strokeWidth={2} fill="#0b6e75" fillOpacity={0.14} />
                  <ReferenceDot x={onGraph} y={Number(perHead(onGraph, curve).toFixed(2))} r={7} fill="#fbb315" stroke="#fff" strokeWidth={3} />
                </AreaChart>
              </ResponsiveContainer>
              <p className="text-center text-xs text-ink-2">Team size</p>
            </div>
          </div>
        </Reveal>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[{ from: 1, to: INCLUDED, starter: BASE.starter, pro: BASE.pro }, ...BANDS].map((b, k) => {
            const on = k === i + 1;
            const base = k === 0;
            return (
              <button key={b.from} type="button" aria-pressed={on} onClick={() => setUsers(b.to ?? b.from)} className={`relative rounded-2xl border p-4 text-left ${on ? 'border-transparent text-white' : 'border-edge hover:border-teal'}`}>
                {on && <motion.span layoutId="band" className="absolute inset-0 rounded-2xl bg-teal" transition={{ duration: 0.3, ease: EASE }} />}
                <span className="relative block text-sm">{base ? `Up to ${INCLUDED}` : b.to ? `${b.from} to ${b.to}` : `${b.from} or more`}</span>
                <span className="relative block text-2xl font-semibold">{base ? rupees(b.starter) : '+' + rupees(b.starter)}</span>
                <span className={`relative block text-xs ${on ? 'text-white/80' : 'text-ink-2'}`}>{base ? `a month. Pro ${rupees(b.pro)}` : `each a month. Pro +${rupees(b.pro)}`}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {PLANS.map((p, k) => {
            const best = p.id === 'pro';
            // Up to 10 the price is flat, so the per-person figure shown is the one for a full team of 10.
            const rate = perHead(Math.max(users, INCLUDED), p.id);
            const off = Math.round((1 - rate / perHead(INCLUDED, p.id)) * 100);
            return (
              <Reveal key={p.id} delay={k * 0.08}>
                <motion.article whileHover={{ y: -6 }} transition={{ duration: 0.2, ease: EASE }} className={`flex h-full flex-col rounded-3xl p-6 md:p-8 ${best ? 'bg-deep text-white' : 'border border-edge bg-white'}`}>
                  <h3 className="text-2xl font-semibold">{p.name}</h3>
                  <p className={best ? 'text-white/70' : 'text-ink-2'}>{p.for}</p>
                  <p className="mt-6 flex flex-wrap items-baseline gap-x-3">
                    <span className="text-6xl font-semibold tracking-tight"><Count value={rate} format={paise} /></span>
                    <span className={`text-base leading-snug ${best ? 'text-white/70' : 'text-ink-2'}`}>per employee<br />a month</span>
                  </p>
                  <dl className={`mt-5 rounded-2xl px-4 py-3 text-sm ${best ? 'bg-white/8' : 'bg-mist'}`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className={best ? 'text-white/70' : 'text-ink-2'}>Monthly total</dt>
                      <dd className="text-lg font-semibold"><Count value={total(users, p.id)} format={rupees} /></dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className={best ? 'text-white/70' : 'text-ink-2'}>Team size</dt>
                      <dd className="font-medium">{covered ? `Up to ${INCLUDED} employees` : `${users} employees`}</dd>
                    </div>
                  </dl>
                  <p className={`mt-3 min-h-6 text-sm font-medium ${best ? 'text-sun' : 'text-teal'}`}>{off > 0 ? `${off}% less per person than a team of ${INCLUDED}` : `Add people and the price per person drops`}</p>
                  <ul className={`mt-6 grid flex-1 content-start gap-3 border-t pt-6 ${best ? 'border-white/15' : 'border-edge'}`}>
                    {p.features.map((f) => <li key={f} className="flex gap-3"><Check className={`mt-0.5 size-5 shrink-0 ${best ? 'text-mint' : 'text-teal'}`} />{f}</li>)}
                  </ul>
                  <a href={contactLinks[0]?.href ?? '/app/'} className={`mt-8 inline-flex min-h-13 items-center justify-center rounded-xl px-6 font-semibold ${best ? 'bg-sun text-deep' : 'border border-teal text-teal hover:bg-mist'}`}>{contactLinks.length ? `Choose ${p.name}` : 'Login'}</a>
                </motion.article>
              </Reveal>
            );
          })}
        </div>

        <div className="mt-6 text-center">
          <button type="button" aria-expanded={compare} onClick={() => setCompare((v) => !v)} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 font-medium text-teal">
            {compare ? 'Hide the comparison' : 'Compare every feature'}<ChevronDown className={`size-4 transition-transform duration-200 ${compare ? 'rotate-180' : ''}`} />
          </button>
          <AnimatePresence initial={false}>
            {compare && (
              <motion.ul initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE }} className="mx-auto mt-3 max-w-2xl overflow-hidden rounded-2xl border border-edge text-left text-sm">
                <li className="grid grid-cols-[1fr_72px_72px] bg-mist px-4 py-3 font-semibold"><span>Feature</span><span className="text-center">Starter</span><span className="text-center">Pro</span></li>
                {PLANS.flatMap((p) => p.features.map((f) => ({ f, starter: p.id === 'starter' }))).map(({ f, starter }) => (
                  <li key={f} className="grid grid-cols-[1fr_72px_72px] items-center border-t border-edge px-4 py-3">
                    <span>{f}</span>
                    <span className="grid place-items-center">{starter ? <Check className="size-5 text-teal" aria-label="Included" /> : <Minus className="size-5 text-ink-2/50" aria-label="Not included" />}</span>
                    <span className="grid place-items-center"><Check className="size-5 text-teal" aria-label="Included" /></span>
                  </li>
                ))}
              </motion.ul>
            )}
          </AnimatePresence>
          <p className="mt-4 text-sm text-ink-2">Prices are in Indian rupees. GST is extra.</p>
        </div>
      </Wrap>
    </section>
  );
}
