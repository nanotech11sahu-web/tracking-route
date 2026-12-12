import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion';
import { Camera, Check, ChartColumn, ClipboardCheck, MapPin, Store } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EASE, Heading, Wrap } from './kit';

const STEPS = [
  { icon: Camera, title: 'Punch in with a selfie', body: 'The employee starts the day in the app. Time, place and photo are saved.' },
  { icon: Store, title: 'Check in at each shop', body: 'Search the shop or add a new one, choose the purpose and take a photo at the door.' },
  { icon: ClipboardCheck, title: 'Record what happened', body: 'Order taken, owner not available, follow-up date and remarks, in a few taps.' },
  { icon: ChartColumn, title: 'Review the day', body: 'Route, kilometres, visits and results are ready on your dashboard.' },
];

const row = 'flex items-center gap-2 rounded-lg border border-edge px-3 py-2.5';
const cta = 'mt-auto rounded-lg bg-teal py-3 text-center font-medium text-white';

function Screen({ step }: { step: number }) {
  if (step === 0)
    return (
      <>
        <p className="font-semibold">Good morning, Ravi</p>
        <div className="grid flex-1 place-items-center rounded-xl bg-mist">
          <div className="grid size-28 place-items-center rounded-full border-4 border-dashed border-teal"><Camera className="size-10 text-teal" /></div>
        </div>
        <p className={row}><MapPin className="size-4 text-teal" />Location found</p>
        <p className={cta}>Punch in at 09:30</p>
      </>
    );
  if (step === 1)
    return (
      <>
        <p className="font-semibold">Which shop?</p>
        <p className="rounded-lg border border-teal px-3 py-2.5">Shar</p>
        {['Sharma General Store', 'Sharda Traders', 'Sharp Mobiles'].map((n, i) => (
          <motion.p key={n} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08, duration: 0.3 }} className={`${row} ${i === 0 ? 'bg-mist font-medium' : ''}`}><Store className="size-4 text-teal" />{n}</motion.p>
        ))}
        <p className={cta}>Take photo and check in</p>
      </>
    );
  if (step === 2)
    return (
      <>
        <p className="font-semibold">How did it go?</p>
        {['Order taken', 'Interested', 'Owner not available'].map((n, i) => (
          <p key={n} className={`${row} justify-between ${i === 0 ? 'border-teal bg-mist font-medium' : ''}`}>{n}{i === 0 && <Check className="size-4 text-teal" />}</p>
        ))}
        <p className={row}>Follow-up: Friday</p>
        <p className={cta}>Check out</p>
      </>
    );
  return (
    <>
      <p className="font-semibold">Today</p>
      {[['Shops visited', '12'], ['Orders', '7'], ['Distance', '14.6 km'], ['Time in shops', '3 h 10 m']].map(([k, v], i) => (
        <motion.p key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, duration: 0.3 }} className={`${row} justify-between`}><span className="text-ink-2">{k}</span><b className="font-semibold">{v}</b></motion.p>
      ))}
      <p className={cta}>Punch out</p>
    </>
  );
}

export function Steps() {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref);
  const still = useReducedMotion();
  const running = auto && seen && !still;

  useEffect(() => {
    if (!running) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 4000);
    return () => clearTimeout(id);
  }, [running, step]);

  return (
    <section id="day" className="py-16 md:py-24">
      <Wrap>
        <Heading title="One working day, from punch in to report" sub="Pick a step to see what your employee sees on the phone." />
        <div ref={ref} className="mt-12 grid items-center gap-10 lg:grid-cols-[1fr_360px] lg:gap-20">
          <ol className="grid gap-3">
            {STEPS.map((s, i) => {
              const on = i === step;
              return (
                <li key={s.title}>
                  <button type="button" aria-current={on ? 'step' : undefined} onClick={() => { setStep(i); setAuto(false); }} className={`relative flex w-full gap-4 overflow-hidden rounded-2xl border p-5 text-left transition-colors duration-200 ${on ? 'border-teal bg-mist' : 'border-edge hover:border-teal/50'}`}>
                    <span className={`grid size-12 shrink-0 place-items-center rounded-xl transition-colors duration-200 ${on ? 'bg-teal text-white' : 'bg-mist text-teal'}`}><s.icon className="size-5" /></span>
                    <span>
                      <span className="block text-lg font-semibold">{i + 1}. {s.title}</span>
                      <span className="mt-1 block text-ink-2">{s.body}</span>
                    </span>
                    {on && running && <motion.span key={step} className="absolute bottom-0 left-0 h-1 w-full origin-left bg-teal" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 4, ease: 'linear' }} />}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mx-auto w-full max-w-[320px] rounded-[2.5rem] border-8 border-deep bg-white p-2 shadow-[0_24px_50px_rgba(8,41,45,0.07)]">
            <div className="mx-auto mb-2 h-1.5 w-20 rounded-full bg-deep/20" />
            <div className="h-[440px] overflow-hidden" aria-live={running ? 'off' : 'polite'}>
              <AnimatePresence mode="wait">
                <motion.div key={step} initial={{ opacity: 0, x: 32 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -32 }} transition={{ duration: 0.2, ease: EASE }} className="flex h-full flex-col gap-3 p-3 text-sm">
                  <Screen step={step} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  );
}
