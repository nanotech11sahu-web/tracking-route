import { animate, motion, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

export const EASE = [0.16, 1, 0.3, 1] as const;
export const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');

export function Wrap({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-[1200px] px-4 md:px-6 ${className}`}>{children}</div>;
}

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div className={className} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: 0.5, delay, ease: EASE }}>
      {children}
    </motion.div>
  );
}

export function Heading({ title, sub, light }: { title: string; sub: string; light?: boolean }) {
  return (
    <Reveal className="max-w-2xl">
      <h2 className={`text-[clamp(1.75rem,3.6vw,2.75rem)] leading-[1.15] font-semibold tracking-tight text-balance ${light ? 'text-white' : ''}`}>{title}</h2>
      <p className={`mt-3 text-lg leading-relaxed ${light ? 'text-white/75' : 'text-ink-2'}`}>{sub}</p>
    </Reveal>
  );
}

/** Counts from the last shown value to the new one. */
export function Count({ value, format = (n: number) => String(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const still = useReducedMotion();
  const [shown, setShown] = useState(0);
  const last = useRef(0);
  useEffect(() => {
    if (!seen) return;
    const c = animate(last.current, value, { duration: still ? 0 : 0.6, ease: EASE, onUpdate: (v) => { last.current = v; setShown(v); } });
    return () => c.stop();
  }, [value, seen, still]);
  return <span ref={ref}>{format(shown)}</span>;
}

export function Tabs<T extends string>({ value, onChange, options, label, dark }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; label: string; dark?: boolean }) {
  return (
    <div role="group" aria-label={label} className={`inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border p-1 ${dark ? 'border-white/15 bg-white/5' : 'border-edge bg-white'}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(o.value)} className={`relative min-h-11 rounded-lg px-4 text-sm font-medium whitespace-nowrap ${on ? 'text-white' : dark ? 'text-white/70 hover:text-white' : 'text-ink-2 hover:text-ink'}`}>
            {on && <motion.span layoutId={'tab-' + label} className="absolute inset-0 rounded-lg bg-teal" transition={{ duration: 0.3, ease: EASE }} />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Logo() {
  return (
    <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0b6e75" />
      <path d="M7 23c5 0 4-9 9-9s3 5 9-5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="7" cy="23" r="2.6" fill="#fff" />
      <circle cx="25" cy="9" r="3" fill="#fbb315" />
    </svg>
  );
}
