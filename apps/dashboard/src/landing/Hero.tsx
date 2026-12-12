import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { EASE, Wrap } from './kit';

/** Example day: made-up shops on a drawn street map. */
const ROUTE: Array<[number, number]> = [[50, 400], [130, 388], [130, 280], [130, 120], [270, 120], [372, 120], [372, 200], [372, 280], [470, 280], [470, 170], [560, 170], [560, 72]];
const SHOPS = [
  { at: 2, name: 'Gupta Provision', time: '10:05', mins: 14, result: 'Order taken', tone: '#0aac23', note: 'Repeat order' },
  { at: 4, name: 'New Fashion House', time: '11:00', mins: 9, result: 'Owner not available', tone: '#fbb315', note: 'Try after lunch' },
  { at: 6, name: 'Sharma General Store', time: '11:42', mins: 18, result: 'Order taken', tone: '#0aac23', note: 'Follow-up on Friday' },
  { at: 8, name: 'City Electricals', time: '14:10', mins: 12, result: 'Follow-up set', tone: '#257de0', note: 'Wants a price list' },
  { at: 10, name: 'Maa Textiles', time: '16:25', mins: 21, result: 'Order taken', tone: '#0aac23', note: 'New customer' },
];

const lengths = ROUTE.slice(1).map((p, i) => Math.hypot(p[0] - ROUTE[i][0], p[1] - ROUTE[i][1]));
const TOTAL = lengths.reduce((a, b) => a + b, 0);
/** Share of the route walked when reaching point i. */
const share = (i: number) => lengths.slice(0, i).reduce((a, b) => a + b, 0) / TOTAL;

function pointAt(t: number): [number, number] {
  let left = t * TOTAL;
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i]) {
      const k = left / lengths[i];
      return [ROUTE[i][0] + (ROUTE[i + 1][0] - ROUTE[i][0]) * k, ROUTE[i][1] + (ROUTE[i + 1][1] - ROUTE[i][1]) * k];
    }
    left -= lengths[i];
  }
  return ROUTE[ROUTE.length - 1];
}

const clock = (t: number) => {
  const m = Math.round(9.5 * 60 + t * 8.5 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

function DayReplay() {
  const still = useReducedMotion();
  const [t, setT] = useState(still ? 1 : 0);
  const [playing, setPlaying] = useState(!still);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
      const dt = Math.min(64, now - prev);
      prev = now;
      setT((v) => (v >= 1 ? 0 : Math.min(1, v + dt / 14000)));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const done = useMemo(() => SHOPS.map((s) => t >= share(s.at) - 0.001), [t]);
  const visits = done.filter(Boolean).length;
  const orders = SHOPS.filter((s, i) => done[i] && s.result === 'Order taken').length;
  const current = picked ?? (visits > 0 ? visits - 1 : null);
  const [x, y] = pointAt(t);
  const path = ROUTE.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join('');

  return (
    <div className="overflow-hidden rounded-2xl border border-white/15 bg-deep-2 shadow-[0_24px_60px_rgba(0,0,0,0.07)]">
      <div className="grid grid-cols-3 divide-x divide-white/10 border-b border-white/10">
        {[['Visits', String(visits)], ['Orders', String(orders)], ['Distance', (t * 14.6).toFixed(1) + ' km']].map(([k, v]) => (
          <div key={k} className="px-3 py-3 sm:px-4">
            <p className="text-xs text-white/60">{k}</p>
            <p className="text-xl font-semibold whitespace-nowrap tabular-nums sm:text-2xl">{v}</p>
          </div>
        ))}
      </div>

      <div className="relative">
        <svg viewBox="0 0 620 450" className="block w-full" role="group" aria-label="Example route of one employee through five shops">
          <rect width="620" height="450" fill="#0c3237" />
          <g fill="#11424a">
            {[[24, 24, 80, 70], [158, 24, 190, 70], [398, 24, 136, 70], [24, 146, 80, 110], [158, 146, 190, 108], [398, 146, 48, 108], [500, 196, 100, 130], [24, 306, 80, 60], [158, 306, 190, 100], [398, 306, 80, 100]].map(([a, b, w, h], i) => (
              <rect key={i} x={a} y={b} width={w} height={h} rx="8" />
            ))}
          </g>
          <g stroke="#1a545c" strokeWidth="18" strokeLinecap="round" fill="none">
            <path d="M-10 120H640" /><path d="M-10 280H640" /><path d="M130 -10V460" /><path d="M372 -10V460" /><path d="M470 100V460" /><path d="M560 -10V180" />
          </g>
          <path d={path} fill="none" stroke="#7fd6d0" strokeOpacity="0.35" strokeWidth="3" className="marching" />
          <path d={path} fill="none" stroke="#7fd6d0" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={TOTAL} strokeDashoffset={TOTAL * (1 - t)} />
          {SHOPS.map((s, i) => {
            const [px, py] = ROUTE[s.at];
            const on = done[i];
            return (
              <g key={s.name} transform={`translate(${px} ${py})`} role="button" tabIndex={0} aria-label={`Visit ${i + 1}, ${s.name}`} className="cursor-pointer"
                onClick={() => { setPlaying(false); setPicked(i); setT(share(s.at)); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPlaying(false); setPicked(i); setT(share(s.at)); } }}>
                <circle r="26" fill="transparent" />
                <motion.g initial={false} animate={{ scale: current === i ? 1.3 : 1 }} transition={{ duration: 0.3, ease: EASE }}>
                  <circle r="16" fill={on ? s.tone : '#0c3237'} stroke={on ? '#fff' : '#7fd6d0'} strokeWidth="3" />
                  <text textAnchor="middle" y="5" fontSize="14" fontWeight="600" fill={on ? '#08292d' : '#fff'}>{i + 1}</text>
                </motion.g>
              </g>
            );
          })}
          <g transform={`translate(${x} ${y})`} pointerEvents="none">
            <circle r="14" fill="#fbb315" className="ping-ring" />
            <circle r="9" fill="#fbb315" stroke="#fff" strokeWidth="3" />
          </g>
        </svg>

        <div className="pointer-events-none absolute inset-x-3 bottom-3 sm:right-auto sm:w-72">
          <AnimatePresence mode="wait">
            {current !== null && (
              <motion.div key={current} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2, ease: EASE }} className="rounded-xl bg-white p-3 text-sm text-ink-2">
                <p className="font-semibold text-ink">{current + 1}. {SHOPS[current].name}</p>
                <p className="flex items-center gap-2 text-ink"><span className="size-2 rounded-full" style={{ background: SHOPS[current].tone }} />{SHOPS[current].result}</p>
                <p>{SHOPS[current].time}, stayed {SHOPS[current].mins} minutes</p>
                <p>{SHOPS[current].note}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex items-center gap-3 px-3 py-3">
        <button type="button" onClick={() => { setPicked(null); setPlaying((p) => !p); }} aria-label={playing ? 'Pause the replay' : 'Play the replay'} className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-deep">
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <input type="range" min={0} max={1000} value={Math.round(t * 1000)} aria-label="Time of day" aria-valuetext={clock(t)} onChange={(e) => { setPlaying(false); setPicked(null); setT(Number(e.target.value) / 1000); }} className="h-11 min-w-0 flex-1 !accent-mint" />
        <span className="w-14 shrink-0 text-right font-semibold tabular-nums">{clock(t)}</span>
      </div>
    </div>
  );
}

export function Hero() {
  const words = 'Know which shops your team visited today'.split(' ');
  return (
    <section className="road-grid bg-deep text-white">
      <Wrap className="grid items-center gap-12 py-12 lg:grid-cols-[0.9fr_1.1fr] lg:py-20">
        <div>
          <h1 className="text-[clamp(2.25rem,4.6vw,3.5rem)] leading-[1.1] font-semibold tracking-tight" aria-label={words.join(' ')}>
            {words.map((w, i) => (
              <motion.span key={i} aria-hidden className="mr-[0.25em] inline-block" initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, duration: 0.5, ease: EASE }}>{w}</motion.span>
            ))}
          </h1>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4, duration: 0.5 }}>
            <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-white/75">Selfie attendance, live location and a photo from every shop. Drag the timeline to see how one working day looks on your screen.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#pricing" className="inline-flex min-h-13 items-center rounded-xl bg-sun px-7 font-semibold text-deep transition-transform duration-150 hover:-translate-y-0.5">See pricing</a>
              <a href="/app/" className="inline-flex min-h-13 items-center rounded-xl border border-white/30 px-7 font-medium hover:bg-white/10">Login to dashboard</a>
            </div>
            <p className="mt-6 text-sm text-white/60">₹99 a month covers up to 10 employees. Each extra one costs less as your team grows.</p>
          </motion.div>
        </div>
        <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.2, duration: 0.6, ease: EASE }} className="min-w-0">
          <DayReplay />
          <p className="mt-2 text-right text-xs text-white/55">Example day with made-up shops. Tap a numbered shop.</p>
        </motion.div>
      </Wrap>
    </section>
  );
}
