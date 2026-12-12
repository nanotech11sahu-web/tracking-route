import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { BatteryLow, Check, Clock, FileSpreadsheet, MapPinOff, ShieldAlert, Upload } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Count, EASE, Heading, Reveal, Wrap } from './kit';

function Card({ title, body, children, className = '', delay = 0 }: { title: string; body: string; children: ReactNode; className?: string; delay?: number }) {
  return (
    <Reveal delay={delay} className={`min-w-0 ${className}`}>
      <article className="flex h-full flex-col rounded-2xl border border-white/12 bg-white/5 p-6">
        <h3 className="text-xl font-semibold">{title}</h3>
        <p className="mt-2 text-white/70">{body}</p>
        <div className="mt-6 flex flex-1 flex-col justify-end">{children}</div>
      </article>
    </Reveal>
  );
}

const ALERTS = [
  { icon: ShieldAlert, text: 'Fake GPS reported', who: 'Imran', color: '#ff7b7d' },
  { icon: MapPinOff, text: 'Location switched off', who: 'Priya', color: '#fbb315' },
  { icon: Clock, text: 'Stopped for 45 minutes', who: 'Ravi', color: '#7fd6d0' },
  { icon: BatteryLow, text: 'Battery at 9%', who: 'Sunita', color: '#fbb315' },
  { icon: Clock, text: 'Not punched in yet', who: 'Arjun', color: '#ff7b7d' },
];

function Alerts() {
  const [n, setN] = useState(0);
  const ref = useRef<HTMLUListElement>(null);
  const seen = useInView(ref);
  const still = useReducedMotion();
  useEffect(() => {
    if (!seen || still) return;
    const id = setInterval(() => setN((v) => v + 1), 2200);
    return () => clearInterval(id);
  }, [seen, still]);
  const shown = [0, 1, 2].map((i) => ({ key: n - i, ...ALERTS[(((n - i) % ALERTS.length) + ALERTS.length) % ALERTS.length] }));
  return (
    <ul ref={ref} className="grid gap-2 overflow-hidden">
      <AnimatePresence initial={false} mode="popLayout">
        {shown.map((a) => (
          <motion.li layout key={a.key} initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: EASE }} className="flex items-center gap-3 rounded-xl bg-deep p-3">
            <a.icon className="size-5 shrink-0" style={{ color: a.color }} />
            <span className="min-w-0"><span className="block truncate text-sm font-medium">{a.text}</span><span className="block text-xs text-white/60">{a.who}</span></span>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}

function Offline() {
  const [online, setOnline] = useState(false);
  const [items, setItems] = useState([{ id: 1, sent: false }]);
  useEffect(() => {
    if (!online) return;
    const id = setTimeout(() => setItems((l) => l.map((x) => ({ ...x, sent: true }))), 600);
    return () => clearTimeout(id);
  }, [online, items.length]);
  return (
    <div>
      <button type="button" role="switch" aria-checked={online} onClick={() => setOnline((v) => !v)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-deep px-4">
        <span className="font-medium">Phone network: {online ? 'On' : 'Off'}</span>
        <span className={`flex h-6 w-11 rounded-full p-0.5 transition-colors duration-200 ${online ? 'justify-end bg-go' : 'justify-start bg-white/25'}`}><motion.span layout className="size-5 rounded-full bg-white" /></span>
      </button>
      <ul className="mt-2 grid gap-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {items.slice(-3).map((x) => (
            <motion.li key={x.id} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex items-center justify-between rounded-xl bg-deep px-4 py-2.5 text-sm">
              <span>Visit {x.id}</span>
              <span className={`flex items-center gap-1.5 ${x.sent ? 'text-mint' : 'text-sun'}`}>{x.sent ? <><Check className="size-4" />Sent</> : <><Clock className="size-4" />Saved on phone</>}</span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <button type="button" onClick={() => setItems((l) => [...l, { id: l.length + 1, sent: false }])} className="mt-2 min-h-11 w-full rounded-xl border border-white/25 text-sm font-medium hover:bg-white/10">Add a visit</button>
    </div>
  );
}

function ExcelDemo() {
  const [run, setRun] = useState<'idle' | 'busy' | 'done'>('idle');
  return (
    <div>
      <div className="flex items-center gap-3 rounded-xl bg-deep p-4">
        <FileSpreadsheet className="size-8 shrink-0 text-mint" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">shop-list.xlsx</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
            {run !== 'idle' && <motion.div className="h-full origin-left bg-mint" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 1.8, ease: 'easeInOut' }} onAnimationComplete={() => setRun('done')} />}
          </div>
        </div>
      </div>
      <p className="mt-3 text-sm text-white/70" aria-live="polite">
        {run === 'done' ? <><b className="text-2xl font-semibold text-white"><Count value={2400} format={(n) => Math.round(n).toLocaleString('en-IN')} /></b> shops added (example)</> : run === 'busy' ? 'Uploading' : 'Press the button to try it'}
      </p>
      <button type="button" disabled={run === 'busy'} onClick={() => setRun(run === 'done' ? 'idle' : 'busy')} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/25 text-sm font-medium hover:bg-white/10 disabled:opacity-60">
        <Upload className="size-4" />{run === 'done' ? 'Reset' : 'Upload example file'}
      </button>
    </div>
  );
}

export function Features() {
  return (
    <section id="features" className="road-grid bg-deep py-16 text-white md:py-24">
      <Wrap>
        <Heading light title="Built for real field work" sub="Try each one. These are small examples of how the app and dashboard behave." />
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Card title="Alerts as they happen" body="Fake GPS, location off, long stops, low battery and missed punch-ins."><Alerts /></Card>
          <Card delay={0.08} title="Works with weak network" body="Visits stay on the phone and go out when the network returns."><Offline /></Card>
          <Card delay={0.16} className="md:col-span-2 lg:col-span-1" title="Your shop list from Excel" body="Upload thousands of businesses once. Your team searches them by name or number."><ExcelDemo /></Card>
        </div>
      </Wrap>
    </section>
  );
}
