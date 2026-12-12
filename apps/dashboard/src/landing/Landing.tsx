import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { Menu, Plus, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { COMPANY, contactLinks } from './contact';
import { randomQuestions } from './faq';
import { Features } from './Features';
import { Hero } from './Hero';
import { EASE, Heading, Logo, Reveal, Wrap } from './kit';
import { Steps } from './Steps';

// The graph sections load after the first screen is up.
const Reports = lazy(() => import('./Reports'));
const Pricing = lazy(() => import('./Pricing'));

const NAV = [['day', 'How it works'], ['reports', 'Reports'], ['features', 'Features'], ['pricing', 'Pricing'], ['faq', 'Questions']];

function Header() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('');
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 200, damping: 40 });

  useEffect(() => {
    const onScroll = () => {
      let found = '';
      for (const [id] of NAV) if ((document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * 0.4) found = id;
      setActive(found);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('keydown', onKey); };
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-deep text-white">
      <Wrap className="flex min-h-18 items-center justify-between gap-4">
        <a href="/" className="flex min-h-11 items-center gap-2 text-sm font-semibold whitespace-nowrap sm:text-lg"><Logo />PMC SMART TRACK</a>
        <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
          {NAV.map(([id, label]) => (
            <a key={id} href={'#' + id} aria-current={active === id ? 'true' : undefined} className={`relative inline-flex min-h-11 items-center px-4 font-medium ${active === id ? 'text-white' : 'text-white/65 hover:text-white'}`}>
              {label}
              {active === id && <motion.span layoutId="nav" className="absolute inset-x-4 bottom-1 h-0.5 rounded-full bg-sun" />}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <a href="/app/" className="inline-flex min-h-11 items-center rounded-xl bg-white px-6 font-semibold text-deep hover:bg-mist">Login</a>
          <button type="button" aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((v) => !v)} className="grid size-11 place-items-center rounded-xl border border-white/25 lg:hidden">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </Wrap>
      <motion.div className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-sun" style={{ scaleX: progress }} />
      <AnimatePresence>
        {open && (
          <motion.nav aria-label="Main" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2, ease: EASE }} className="absolute inset-x-0 top-full grid border-b border-white/10 bg-deep px-4 pb-4 lg:hidden">
            {NAV.map(([id, label]) => <a key={id} href={'#' + id} onClick={() => setOpen(false)} className="flex min-h-12 items-center border-t border-white/10 font-medium">{label}</a>)}
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const [questions] = useState(() => randomQuestions(7));
  return (
    <section id="faq" className="bg-mist py-16 md:py-24">
      <Wrap className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
        <Heading title="Common questions" sub="Short answers before you start." />
        <div className="grid content-start gap-2">
          {questions.map(([q, a], i) => {
            const on = open === i;
            return (
              <Reveal key={q} delay={i * 0.05}>
                <div className={`rounded-2xl border bg-white ${on ? 'border-teal' : 'border-edge'}`}>
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : i)} className="flex min-h-16 w-full items-center justify-between gap-4 px-5 text-left text-lg font-medium">
                    {q}
                    <Plus className={`size-5 shrink-0 text-teal transition-transform duration-200 ${on ? 'rotate-45' : ''}`} />
                  </button>
                  <AnimatePresence initial={false}>
                    {on && <motion.p initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: EASE }} className="px-5 pb-5 text-ink-2">{a}</motion.p>}
                  </AnimatePresence>
                </div>
              </Reveal>
            );
          })}
        </div>
      </Wrap>
    </section>
  );
}

function Closing() {
  return (
    <section className="overflow-hidden bg-teal py-16 text-center text-white md:py-20">
      <Wrap>
        <svg viewBox="0 0 600 80" className="mx-auto mb-6 h-16 w-full max-w-xl" aria-hidden>
          <motion.path d="M10 60C80 60 90 20 160 20S250 62 320 56 400 14 460 24 540 50 590 22" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="3" strokeLinecap="round" initial={{ pathLength: 0 }} whileInView={{ pathLength: 1 }} viewport={{ once: true }} transition={{ duration: 1.6, ease: EASE }} />
          {[[10, 60], [160, 20], [320, 56], [460, 24], [590, 22]].map(([x, y], i) => (
            <motion.circle key={i} cx={x} cy={y} r="8" fill="#fbb315" initial={{ opacity: 0, scale: 0 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true }} transition={{ delay: 0.2 + i * 0.3, duration: 0.3 }} />
          ))}
        </svg>
        <h2 className="text-[clamp(1.75rem,3.6vw,2.75rem)] leading-tight font-semibold tracking-tight">See today’s visits now</h2>
        <p className="mt-3 text-lg text-white/80">Already using PMC SMART TRACK? Sign in to open your dashboard.</p>
        <a href="/app/" className="mt-8 inline-flex min-h-13 items-center rounded-xl bg-white px-10 font-semibold text-deep transition-transform duration-150 hover:-translate-y-0.5">Login</a>
        {contactLinks.length > 0 && (
          <p className="mt-6">New to PMC SMART TRACK? {contactLinks.map((l) => <a key={l.href} href={l.href} className="inline-block px-3 py-2 underline">{l.label}</a>)}</p>
        )}
      </Wrap>
    </section>
  );
}

function Footer() {
  const link = 'flex min-h-11 items-center break-all text-white/75 hover:text-white hover:underline';
  return (
    <footer className="bg-deep pt-14 text-white">
      <Wrap className="grid gap-10 md:grid-cols-[1.6fr_0.8fr_0.8fr_1.4fr]">
        <div>
          <p className="flex items-center gap-2.5 text-xl font-semibold"><Logo />PMC SMART TRACK</p>
          <p className="mt-3 font-semibold text-sun">{COMPANY.tagline}</p>
          <p className="mt-2 max-w-sm text-white/70">GPS employee tracking, attendance and field visit management for business teams.</p>
        </div>
        <nav aria-label="Product">
          <h2 className="font-semibold">Product</h2>
          {NAV.slice(0, 4).map(([id, label]) => <a key={id} href={'#' + id} className={link}>{label}</a>)}
        </nav>
        <nav aria-label="Account">
          <h2 className="font-semibold">Account</h2>
          <a href="/app/" className={link}>Login</a>
          <a href="#faq" className={link}>Questions</a>
          <a href="/privacy" className={link}>Privacy policy</a>
        </nav>
        <address className="not-italic">
          <h2 className="font-semibold">{COMPANY.name}</h2>
          <a href={'https://' + COMPANY.website} target="_blank" rel="noreferrer" className={link}>Website: {COMPANY.website}</a>
          <a href={'tel:+91' + COMPANY.phone} className={link}>Contact: {COMPANY.phone}</a>
          <a href={'mailto:' + COMPANY.email} className={link}>Email: {COMPANY.email}</a>
        </address>
      </Wrap>
      <Wrap className="mt-10"><p className="border-t border-white/15 py-6 text-sm text-white/60">© {new Date().getFullYear()} PMC SMART TRACK. All rights reserved. A product of {COMPANY.name}.</p></Wrap>
    </footer>
  );
}

export function Landing() {
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3">Skip to content</a>
      <Header />
      <main id="main">
        <Hero />
        <Steps />
        <Suspense fallback={<div id="reports" className="min-h-[600px] bg-mist" />}><Reports /></Suspense>
        <Features />
        <Suspense fallback={<div id="pricing" className="min-h-[900px]" />}><Pricing /></Suspense>
        <Faq />
        <Closing />
      </main>
      <Footer />
    </>
  );
}
