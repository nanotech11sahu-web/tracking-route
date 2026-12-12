import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { contactLinks } from './contact';
import { Count, EASE, Heading, Reveal, rupees, Tabs, Wrap } from './kit';

// Rate per employee per month. The team size picks the band, and that rate applies to every employee.
const BANDS = [
  { from: 1, to: 5, starter: 99, standard: 149, pro: 199 },
  { from: 6, to: 10, starter: 89, standard: 139, pro: 189 },
  { from: 11, to: null, starter: 79, standard: 129, pro: 179 },
];
type Plan = 'starter' | 'standard' | 'pro';
const bandOf = (n: number) => BANDS.reduce((found, b, i) => (n >= b.from ? i : found), 0);
const label = (b: (typeof BANDS)[number]) => (b.to ? `${b.from} to ${b.to} employees` : `More than ${b.from - 1} employees`);
const clamp = (n: number) => Math.min(5000, Math.max(1, Math.floor(n) || 1));
const SLIDER_MAX = 50;

const PLANS = [
  { id: 'starter' as const, name: 'Starter', for: 'Attendance, tracking and shop visits', features: ['Selfie punch in and punch out', 'Live map and route history', 'Shop visits with photo and result', 'Shop list upload from Excel', 'Android app for employees'] },
  { id: 'standard' as const, name: 'Standard', for: 'Everything in Starter, plus reports', features: ['All nine report pages with graphs', 'CSV and Excel downloads', 'Follow-up tracking'] },
  { id: 'pro' as const, name: 'Pro', for: 'Everything in Standard, plus control tools', features: ['Alerts for fake GPS and location off', 'Manager logins limited to their team', 'Record of changes made by admins'] },
];
const TABS = PLANS.map((p) => ({ value: p.id, label: p.name }));

export default function Pricing() {
  const [users, setUsers] = useState(20);
  const [curve, setCurve] = useState<Plan>('pro');
  const [compare, setCompare] = useState(false);
  const i = bandOf(users);
  const band = BANDS[i];
  const next = BANDS[i + 1];
  const points = Array.from({ length: SLIDER_MAX }, (_, k) => ({ team: k + 1, rate: BANDS[bandOf(k + 1)][curve] }));

  return (
    <section id="pricing" className="py-16 md:py-24">
      <Wrap>
        <Heading title="The bigger your team, the lower your rate" sub="Three plans, priced per employee per month. Set your team size and every price updates." />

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
              {[3, 5, 10, 25, 50].map((n) => (
                <button key={n} type="button" aria-pressed={users === n} onClick={() => setUsers(n)} className={`min-h-11 rounded-lg border px-4 text-sm font-medium ${users === n ? 'border-teal bg-teal text-white' : 'border-edge bg-white hover:border-teal'}`}>{n} people</button>
              ))}
            </div>
            <p className="mt-4 text-sm text-ink-2" aria-live="polite">
              {next ? `Add ${next.from - users} more to reach ${rupees(next.starter)} per employee on Starter.` : 'You are on our lowest rate.'}
            </p>
          </div>

          <div className="min-w-0 rounded-2xl border border-edge p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-medium">Rate per employee by team size</p>
              <Tabs label="Plan on graph" value={curve} onChange={setCurve} options={TABS} />
            </div>
            <div className="mt-4">
              <ResponsiveContainer width="100%" height={240}>
                <AreaChart data={points} margin={{ left: -8, right: 12, top: 8 }} onClick={(e) => e?.activeLabel && setUsers(Number(e.activeLabel))}>
                  <CartesianGrid vertical={false} stroke="#d8e3e4" />
                  <XAxis dataKey="team" type="number" domain={[1, SLIDER_MAX]} ticks={[1, 10, 20, 30, 40, 50]} tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis domain={[0, 220]} tickFormatter={(v) => '₹' + v} tickLine={false} axisLine={false} fontSize={12} />
                  <Tooltip formatter={(v) => [rupees(Number(v)), 'Per employee']} labelFormatter={(l) => `${l} employees`} contentStyle={{ borderRadius: 10, border: '1px solid #d8e3e4', fontSize: 13 }} />
                  <Area type="stepAfter" dataKey="rate" stroke="#0b6e75" strokeWidth={2} fill="#0b6e75" fillOpacity={0.14} />
                  <ReferenceDot x={Math.min(users, SLIDER_MAX)} y={band[curve]} r={7} fill="#fbb315" stroke="#fff" strokeWidth={3} />
                </AreaChart>
              </ResponsiveContainer>
              <p className="text-center text-xs text-ink-2">Team size</p>
            </div>
          </div>
        </Reveal>

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {BANDS.map((b, k) => {
            const on = k === i;
            return (
              <button key={b.from} type="button" aria-pressed={on} onClick={() => setUsers(b.from)} className={`relative rounded-2xl border p-4 text-left ${on ? 'border-transparent text-white' : 'border-edge hover:border-teal'}`}>
                {on && <motion.span layoutId="band" className="absolute inset-0 rounded-2xl bg-teal" transition={{ duration: 0.3, ease: EASE }} />}
                <span className="relative block text-sm">{label(b)}</span>
                <span className="relative block text-2xl font-semibold">{rupees(b.starter)} / {rupees(b.standard)} / {rupees(b.pro)}</span>
                <span className={`relative block text-xs ${on ? 'text-white/80' : 'text-ink-2'}`}>Starter, Standard, Pro, per employee a month</span>
              </button>
            );
          })}
        </div>

        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          {PLANS.map((p, k) => {
            const best = p.id === 'pro';
            const rate = band[p.id];
            const less = BANDS[0][p.id] - rate;
            // The box speaks for the whole team-size range, not the one number on the slider.
            const low = rate * band.from;
            return (
              <Reveal key={p.id} delay={k * 0.08}>
                <motion.article whileHover={{ y: -6 }} transition={{ duration: 0.2, ease: EASE }} className={`flex h-full flex-col rounded-3xl p-6 xl:p-8 ${best ? 'bg-deep text-white' : 'border border-edge bg-white'}`}>
                  <h3 className="text-2xl font-semibold">{p.name}</h3>
                  <p className={best ? 'text-white/70' : 'text-ink-2'}>{p.for}</p>
                  <p className="mt-6 flex flex-wrap items-baseline gap-x-3">
                    <span className="text-6xl font-semibold tracking-tight"><Count value={rate} format={rupees} /></span>
                    <span className={`text-base leading-snug ${best ? 'text-white/70' : 'text-ink-2'}`}>per employee<br />a month</span>
                  </p>
                  <dl className={`mt-5 rounded-2xl px-4 py-3 text-sm ${best ? 'bg-white/8' : 'bg-mist'}`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className={best ? 'text-white/70' : 'text-ink-2'}>Monthly total</dt>
                      <dd className="text-right text-lg font-semibold">{band.to ? `${rupees(low)} to ${rupees(rate * band.to)}` : `From ${rupees(low)}`}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className={best ? 'text-white/70' : 'text-ink-2'}>Team size</dt>
                      <dd className="text-right font-medium">{label(band)}</dd>
                    </div>
                  </dl>
                  <p className={`mt-3 min-h-6 text-sm font-medium ${best ? 'text-sun' : 'text-teal'}`}>{less > 0 ? `${rupees(less)} less per employee than a team of 1 to 5` : `Teams of 6 or more pay less per person`}</p>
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
                <li className="grid grid-cols-[1fr_repeat(3,64px)] bg-mist px-4 py-3 font-semibold"><span>Feature</span>{PLANS.map((p) => <span key={p.id} className="text-center">{p.id === 'standard' ? 'Std' : p.name}</span>)}</li>
                {PLANS.flatMap((p, level) => p.features.map((f) => ({ f, level }))).map(({ f, level }) => (
                  <li key={f} className="grid grid-cols-[1fr_repeat(3,64px)] items-center border-t border-edge px-4 py-3">
                    <span>{f}</span>
                    {PLANS.map((p, k) => (
                      <span key={p.id} className="grid place-items-center">{k >= level ? <Check className="size-5 text-teal" aria-label={`In ${p.name}`} /> : <Minus className="size-5 text-ink-2/50" aria-label={`Not in ${p.name}`} />}</span>
                    ))}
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
