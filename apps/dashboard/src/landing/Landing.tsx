import {
  ArrowRight, CalendarCheck, ChartColumn, Check, Clock, FileText, Handshake, Headset, LogIn, MapPin, Plus, Rocket,
  ShieldCheck, Store, Trophy, Users, Route,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import appPhone from '../assets/landing/app-phone.webp';
import heroImg from '../assets/landing/hero.webp';
import factory from '../assets/landing/ind-factory.webp';
import fmcg from '../assets/landing/ind-fmcg.webp';
import pharma from '../assets/landing/ind-pharma.webp';
import sales from '../assets/landing/ind-sales.webp';
import service from '../assets/landing/ind-service.webp';
import wholesale from '../assets/landing/ind-wholesale.webp';
import featMap from '../assets/landing/feat-map.webp';
import featSelfie from '../assets/landing/feat-selfie.webp';
import featVisits from '../assets/landing/feat-visits.webp';
import featBars from '../assets/landing/feat-bars.webp';
import featLeads from '../assets/landing/feat-leads.webp';
import featPie from '../assets/landing/feat-pie.webp';
import stepChart from '../assets/landing/step-chart.webp';
import stepLaptop from '../assets/landing/step-laptop.webp';
import stepPhone from '../assets/landing/step-phone.webp';
import { PLAY_STORE_URL } from './contact';
import { useTiers } from './price';
import { FAQ, TOP_FAQ } from './faq';
import { Wrap } from './kit';
import { page, SiteFooter, SiteHeader } from './site';

// The sample graphs load only when asked for.
const Reports = lazy(() => import('./Reports'));

const btn = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 text-[15px] font-semibold whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5';
const sunBtn = `${btn} bg-sun text-deep`;
const SIGNUP = '/app/signup';
const h2 = 'text-[clamp(1.5rem,2.6vw,2rem)] leading-tight font-bold tracking-tight text-balance';

/** Links to Google Play once the listing is live; until then it opens the contact page. */
function PlayBadge() {
  const cls = 'inline-flex min-h-13 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg border border-white/30 bg-black px-4 text-left text-white';
  const body = (
    <>
      <svg viewBox="0 0 24 24" className="size-7 shrink-0" aria-hidden>
        <path fill="#00d2ff" d="M3 2.5 13 12 3 21.5z" /><path fill="#00f076" d="M3 2.5 16.5 9 13 12z" />
        <path fill="#ffc900" d="M16.5 9 21 12l-4.5 3L13 12z" /><path fill="#ff3a44" d="M13 12l3.5 3L3 21.500z" />
      </svg>
      <span>
        <span className="block text-[10px] tracking-wide uppercase">{PLAY_STORE_URL ? 'Get it on' : 'Coming soon on'}</span>
        <span className="block text-lg leading-5 font-semibold">Google Play</span>
      </span>
    </>
  );
  return PLAY_STORE_URL
    ? <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className={cls}>{body}</a>
    : <a href={page('contact')} className={cls}>{body}</a>;
}

function Hero() {
  return (
    <section id="home" className="overflow-hidden bg-[linear-gradient(180deg,#d6ecfb,#f4faff)]">
      <Wrap className="grid items-center gap-5 pt-7 lg:grid-cols-[0.8fr_1.2fr] lg:pt-0">
        <div className="lg:py-6">
          <h1 className="text-[clamp(2rem,3.4vw,2.75rem)] leading-[1.08] font-extrabold tracking-tight text-deep">
            Your Field Team.<br />Your Business.<br />Complete Control.
          </h1>
          <p className="mt-3 inline-block rounded-xl bg-sun px-4 py-1.5 text-xl font-extrabold text-deep sm:text-2xl">Track. Manage. Achieve.</p>
          <p className="mt-3 max-w-[38ch] text-lg font-medium">Know where your team is, what they do, and how much they achieve.</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a href={SIGNUP} className={`${sunBtn} rounded-full`}><Rocket className="size-5" />Get Started Today<ArrowRight className="size-5" /></a>
            <a href="/app/" className={`${btn} rounded-full bg-deep text-white`}><LogIn className="size-5" />Login to Dashboard</a>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <PlayBadge />
            <p className="text-sm font-medium">Available on Web Dashboard &amp; Android App</p>
          </div>
        </div>
        <img src={heroImg} width="1288" height="656" alt="PMC SMART TRACK dashboard on a laptop, the attendance screen on a phone, and a field employee using the app" className="h-auto w-full self-end [mask-composite:intersect] [mask-image:linear-gradient(90deg,transparent,#000_10%),linear-gradient(180deg,transparent,#000_14%)]" />
      </Wrap>
    </section>
  );
}

const STRIP = [
  { icon: MapPin, color: 'text-sky', lines: ['Live', 'Location Tracking'] },
  { icon: ChartColumn, color: 'text-go', lines: ['Daily Performance', 'Reports'] },
  { icon: Users, color: 'text-sky', lines: ['Smart Team', 'Management'] },
  { icon: ShieldCheck, color: 'text-go', lines: ['Attendance', 'Monitoring'] },
  { icon: Headset, color: 'text-sky', lines: ['Affordable Pricing'] },
];

function Strip() {
  return (
    <Wrap className="py-4">
      <ul className="grid grid-cols-2 gap-y-2 rounded-xl bg-mist py-3 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-edge">
        {STRIP.map(({ icon: Icon, color, lines }) => (
          <li key={lines[0]} className="flex items-center justify-center gap-3 px-2 py-1 text-sm font-semibold">
            <Icon className={`size-8 shrink-0 ${color}`} />
            <span>{lines.map((l) => <span key={l} className="block">{l}</span>)}</span>
          </li>
        ))}
      </ul>
    </Wrap>
  );
}

const FEATURES = [
  { icon: MapPin, color: 'bg-sky', art: featMap, title: 'Live Location Tracking', text: 'Know where your employees are in real-time.' },
  { icon: CalendarCheck, color: 'bg-go', art: featSelfie, title: 'Smart Attendance Management', text: 'Selfie-based attendance with location verification.' },
  { icon: Store, color: 'bg-[#f7941d]', art: featVisits, title: 'Daily Visit Management', text: 'Track which customers your team visited.' },
  { icon: Clock, color: 'bg-[#7c4ddb]', art: featBars, title: 'Working Hours & Distance Reports', text: 'Monitor hours, travel distance and activity.' },
  { icon: Handshake, color: 'bg-[#3d9b35]', art: featLeads, title: 'Lead & Follow-up Management', text: 'Track leads and follow-ups with categories.' },
  { icon: FileText, color: 'bg-[#1469b8]', art: featPie, title: 'Detailed Business Reports', text: 'Get multi-angle reports for better decisions.' },
];

function Title({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-4">
      <span className="hidden h-0.5 w-12 bg-sky sm:block" aria-hidden />
      <h2 className={`${h2} text-center`}>{children}</h2>
      <span className="hidden h-0.5 w-12 bg-sky sm:block" aria-hidden />
    </div>
  );
}

function Features() {
  return (
    <section id="features" className="py-3">
      <Wrap>
        <Title>Powerful Features for Your Business</Title>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
          {FEATURES.map(({ icon: Icon, color, art, title, text }, i) => (
            <li key={title} className="flex flex-col items-center rounded-xl border border-edge px-3 py-4 text-center shadow-sm">
              <span className={`grid size-12 place-items-center rounded-full text-white ${color}`}><Icon className="size-6" /></span>
              <h3 className="mt-3 text-[15px] leading-snug font-bold">{i + 1}. {title}</h3>
              <p className="mt-2 text-sm text-ink-2">{text}</p>
              <img src={art} alt="" loading="lazy" className="mt-auto h-16 w-full object-contain pt-2" />
            </li>
          ))}
        </ol>
      </Wrap>
    </section>
  );
}

const STEPS = [
  { img: stepLaptop, title: 'Register Your Business', points: ['Create a business account', 'Add your employees', 'Configure your team'] },
  { img: stepPhone, title: 'Install the Mobile App', points: [PLAY_STORE_URL ? 'Download from Google Play Store' : 'Install the Android app', 'Login and allow permissions (Location, Camera, Notifications)'] },
  { img: stepChart, title: 'Track & Monitor', points: ['View live location', 'Check visits & reports', 'Grow your business'] },
];

function Steps() {
  return (
    <section id="how" className="py-4">
      <Wrap>
        <Title>Get Started in 3 Simple Steps</Title>
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex items-center gap-4 rounded-xl bg-mist p-4">
              <img src={s.img} alt="" loading="lazy" className="h-auto w-24 shrink-0 rounded-lg mix-blend-multiply" />
              <div>
                <h3 className="flex items-center gap-2 text-[15px] font-bold"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-sky text-white">{i + 1}</span>{s.title}</h3>
                <ul className="mt-2 grid gap-1.5 text-sm">
                  {s.points.map((t) => <li key={t} className="flex items-start gap-2"><span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-go text-white"><Check className="size-3" /></span>{t}</li>)}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </Wrap>
    </section>
  );
}

const INDUSTRIES = [
  [pharma, 'Pharma & Medicine Distributors'], [fmcg, 'FMCG Distributors'], [factory, 'Manufacturing Industries'],
  [wholesale, 'Suppliers & Wholesalers'], [sales, 'Sales & Marketing Teams'], [service, 'Service & Support Teams'],
];

function Industries() {
  return (
    <section id="industries" className="py-4">
      <Wrap>
        <h2 className={`${h2} text-center`}>One Smart Solution for Every Business with a Field Team.</h2>
        <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {INDUSTRIES.map(([img, name]) => (
            <li key={name} className="flex flex-col overflow-hidden rounded-xl bg-deep text-white">
              <img src={img} width="312" height="128" alt="" loading="lazy" className="aspect-[2/1] w-full object-cover" />
              <h3 className="grid grow place-items-center px-2 py-3 text-center text-sm leading-snug font-bold">{name}</h3>
            </li>
          ))}
        </ul>
      </Wrap>
    </section>
  );
}

const STATS = [
  { icon: MapPin, color: 'text-sky', value: '12', label: 'Total Visits' },
  { icon: Route, color: 'text-sky', value: '35.6 km', label: 'Distance Travelled' },
  { icon: Clock, color: 'text-[#7c4ddb]', value: '7h 45m', label: 'Working Duration' },
  { icon: Users, color: 'text-[#f7941d]', value: '8', label: 'Follow-ups' },
];
const INSIGHTS = ['Employee-wise activity', 'Total travel & stop duration', 'Attendance & working hours', 'Customer visits & meeting details', 'Leads and follow-up status'];
const LINE = [8, 20, 27, 38, 49, 42, 52, 45, 50, 46, 62];

function Insights() {
  const [sample, setSample] = useState(false);
  const points = LINE.map((v, i) => `${10 + i * 38},${74 - v}`).join(' ');
  return (
    <section id="reports">
      <Wrap className="grid items-stretch gap-4 py-4 md:grid-cols-2 lg:grid-cols-[1fr_1.35fr_0.85fr]">
        <div className="rounded-xl bg-[linear-gradient(120deg,#062a44,#0b4a6e)] p-5 text-white">
          <h2 className={h2}>Know Exactly What Your Team Did Today.</h2>
          <p className="mt-2 text-white/85">Get detailed insights into team performance with comprehensive reports.</p>
          <button type="button" aria-expanded={sample} aria-controls="sample-reports" onClick={() => setSample((v) => !v)} className={`${sunBtn} mt-4`}>{sample ? 'Hide Sample Reports' : 'View Sample Reports'}<ArrowRight className="size-4" /></button>
        </div>
        <div className="rounded-xl border border-edge p-3 shadow-sm">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {STATS.map(({ icon: Icon, color, value, label }) => (
              <div key={label} className="flex flex-col items-center rounded-lg border border-edge px-1 py-2 text-center">
                <Icon className={`size-5 ${color}`} />
                <dd className="text-lg font-bold whitespace-nowrap">{value}</dd>
                <dt className="text-xs text-ink-2">{label}</dt>
              </div>
            ))}
          </dl>
          <svg viewBox="0 0 400 80" className="mt-2 h-auto w-full text-sky" aria-hidden>
            <polygon points={`10,78 ${points} 390,78`} fill="currentColor" opacity="0.1" />
            <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            {LINE.map((v, i) => <circle key={i} cx={10 + i * 38} cy={74 - v} r="3" fill="currentColor" />)}
          </svg>
        </div>
        <ul className="grid content-center gap-3 text-sm font-medium md:col-span-2 lg:col-span-1">
          {INSIGHTS.map((t) => <li key={t} className="flex items-center gap-2.5"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-go text-white"><Check className="size-3" /></span>{t}</li>)}
        </ul>
      </Wrap>
      <div id="sample-reports">
        {sample && <Suspense fallback={<div className="min-h-[600px] bg-mist" />}><Reports /></Suspense>}
      </div>
    </section>
  );
}

function Faq() {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const questions = all ? [...TOP_FAQ, ...FAQ] : TOP_FAQ;
  return (
    <div id="faq" className="rounded-xl bg-mist p-4">
      <h2 className="text-lg font-bold">Frequently Asked Questions</h2>
      <div className={`mt-3 grid gap-2 ${all ? 'max-h-96 overflow-y-auto pr-1' : ''}`}>
        {questions.map(([q, a]) => {
          const on = open === q;
          return (
            <div key={q} className="rounded-lg border border-edge bg-white">
              <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : q)} className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm font-medium">
                {q}
                <Plus className={`size-4 shrink-0 transition-transform duration-200 ${on ? 'rotate-45' : ''}`} />
              </button>
              {on && <p className="px-3 pb-3 text-sm text-ink-2">{a}</p>}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 min-h-11 text-sm font-semibold text-teal underline">{all ? 'Show fewer questions' : 'More questions'}</button>
    </div>
  );
}

function AppPricingFaq() {
  const tiers = useTiers();
  return (
    <section className="py-4">
      <Wrap className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-[0.95fr_1.5fr_0.95fr]">
        <div className="flex gap-3 self-stretch rounded-xl bg-mist p-4">
          <div className="flex flex-col items-start">
            <h2 className="text-lg leading-snug font-bold">Your Field Team, Connected on the Go.</h2>
            <p className="mt-2 mb-4 text-sm text-ink-2">{PLAY_STORE_URL ? 'Download the PMC Smart Track app from Google Play Store.' : 'The PMC Smart Track Android app is coming to Google Play.'}</p>
            <PlayBadge />
          </div>
          <img src={appPhone} width="176" height="298" alt="" loading="lazy" className="ml-auto h-auto w-20 shrink-0 self-end mix-blend-multiply" />
        </div>
        <div id="pricing" className="self-stretch rounded-xl p-2 text-center lg:order-first lg:col-span-2 xl:order-none xl:col-span-1">
          <h2 className="text-lg font-bold">Simple &amp; Affordable Pricing</h2>
          <p className="text-sm text-ink-2">Choose the right plan for your team.</p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-3">
            {tiers.map((t) => {
              const popular = t.name === 'Small Team';
              return (
                <li key={t.name} className={`relative flex flex-col items-center rounded-xl border-2 bg-white px-2 py-4 ${popular ? 'border-sky shadow-md' : 'border-edge'}`}>
                  {popular && <span className="absolute -top-2.5 rounded bg-sky px-3 text-xs font-bold text-white uppercase">Popular</span>}
                  <h3 className="text-sm font-bold uppercase">{t.name}</h3>
                  <p className={`mt-1 text-4xl font-extrabold ${popular ? 'text-sky' : 'text-go'}`}>₹{t.pricePerUser}</p>
                  <p className="mt-1 text-sm font-semibold">Per user/month</p>
                  <p className="text-xs text-ink-2">({t.users})</p>
                  <a href={SIGNUP} aria-label={`Start free trial, ${t.name}`} className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-lg bg-sun text-sm font-semibold text-deep">Start free</a>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-ink-2">3-day free trial. Prices are in Indian rupees. GST is extra.</p>
        </div>
        <Faq />
      </Wrap>
    </section>
  );
}

function Closing() {
  return (
    <section className="bg-[linear-gradient(100deg,#062a44,#0b4a6e)] py-5 text-white">
      <Wrap className="flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <Trophy className="size-10 shrink-0 text-sun" />
          <div>
            <h2 className="text-xl font-bold">Take Control of Your Field Team Today!</h2>
            <p className="text-sm text-white/80">Make your business smarter with real-time tracking, attendance management and detailed reports.</p>
          </div>
        </div>
        <a href={SIGNUP} className={`${sunBtn} rounded-full`}>Get Started Now<ArrowRight className="size-5" /></a>
        <p><span className="block text-lg font-bold">PMC SMART TRACK</span><span className="block text-sm font-semibold text-sun">Track. Manage. Achieve.</span></p>
      </Wrap>
    </section>
  );
}

export function Landing() {
  // The page renders after load, so the browser cannot jump to "/#pricing" by itself.
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, []);
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:p-3">Skip to content</a>
      <SiteHeader home />
      <main id="main">
        <Hero />
        <Strip />
        <Features />
        <Steps />
        <Industries />
        <Insights />
        <AppPricingFaq />
        <Closing />
      </main>
      <SiteFooter />
    </>
  );
}
