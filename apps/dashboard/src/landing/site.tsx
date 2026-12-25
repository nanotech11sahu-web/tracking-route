// The header, footer and page frames shared by every public page and form.
import { Menu, User, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { COMPANY, PLAY_STORE_URL, SOCIAL } from './contact';
import { Logo, Wrap } from './kit';

/** The server serves these at the root; the dev server only serves them under /app/. */
export const page = (name: 'about' | 'contact' | 'privacy' | 'terms') => (import.meta.env.DEV ? '/app/' : '/') + name;
const HOME = import.meta.env.DEV ? '/app/welcome' : '/';

const NAV = [['home', 'Home'], ['features', 'Features'], ['how', 'How It Works'], ['reports', 'Reports'], ['pricing', 'Pricing'], ['faq', 'FAQ']];

/** On the home page the menu scrolls and follows the reader; elsewhere it leads back to the home page. */
export function SiteHeader({ home = false }: { home?: boolean }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(home ? 'home' : '');
  const to = (id: string) => (home ? '' : HOME) + '#' + id;

  useEffect(() => {
    const onScroll = () => {
      if (!home) return;
      // Sections side by side share a top; the first of them wins.
      let found = 'home';
      let best = -Infinity;
      for (const [id] of NAV) {
        const top = document.getElementById(id)?.getBoundingClientRect().top ?? Infinity;
        if (top < window.innerHeight * 0.4 && top > best + 1) [found, best] = [id, top];
      }
      setActive(found);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('keydown', onKey); };
  }, [home]);

  return (
    <header className="sticky top-0 z-30 bg-deep text-white">
      <Wrap className="flex min-h-18 items-center justify-between gap-3">
        <a href={home ? '#home' : HOME} className="flex min-h-11 items-center gap-2.5 whitespace-nowrap">
          <Logo />
          <span>
            <span className="block text-lg leading-5 font-extrabold text-sun sm:text-2xl sm:leading-6">PMC</span>
            <span className="block text-[11px] font-bold tracking-wide sm:text-sm">SMART TRACK</span>
          </span>
          <span className="hidden border-l border-white/25 pl-3 text-sm font-bold text-sun xl:block">Track. Manage. Achieve.</span>
        </a>
        <nav aria-label="Main" className="hidden items-center lg:flex">
          {NAV.map(([id, label]) => (
            <a key={id} href={to(id)} aria-current={active === id ? 'true' : undefined} className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap ${active === id ? 'bg-sun text-deep' : 'text-white hover:bg-white/10'}`}>{label}</a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <a href="/app/" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 font-semibold text-deep hover:bg-mist"><User className="size-4" />Login</a>
          <button type="button" aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((v) => !v)} className="grid size-11 place-items-center rounded-lg border border-white/25 lg:hidden">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </Wrap>
      {open && (
        <nav aria-label="Main" className="absolute inset-x-0 top-full grid border-t border-white/10 bg-deep px-4 pb-4 lg:hidden">
          {NAV.map(([id, label]) => <a key={id} href={to(id)} onClick={() => setOpen(false)} className="flex min-h-12 items-center border-b border-white/10 font-medium">{label}</a>)}
        </nav>
      )}
    </header>
  );
}

const ICONS = [
  { name: 'Instagram', url: SOCIAL.instagram, color: 'bg-[linear-gradient(45deg,#f58529,#dd2a7b,#8134af)]', path: <g fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="3.5" /><path d="M16.8 7.2h.01" strokeLinecap="round" /></g> },
  { name: 'Facebook', url: SOCIAL.facebook, color: 'bg-[#1877f2]', path: <path d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.5 1.6-1.5h1.7V4.4c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.1v2.4H7.7V14h2.7v8z" /> },
  { name: 'YouTube', url: SOCIAL.youtube, color: 'bg-[#ff0000]', path: <path d="M10 8.5v7l6-3.5z" /> },
  { name: 'Google Play', url: PLAY_STORE_URL, color: 'bg-black', path: <><path fill="#00d2ff" d="M6 4.5 13.5 12 6 19.500z" /><path fill="#00f076" d="M6 4.5 16 10l-2.5 2z" /><path fill="#ffc900" d="M16 10l3.5 2-3.500 2-2.500-2z" /><path fill="#ff3a44" d="M13.500 12l2.500 2L6 19.500z" /></> },
];

/** An icon with no address yet is shown as a picture, not as a link that goes nowhere. */
function Social() {
  return (
    <ul className="flex gap-2">
      {ICONS.map(({ name, url, color, path }) => {
        const icon = <span className={`grid size-9 place-items-center rounded-full ${color}`}><svg viewBox="0 0 24 24" fill="currentColor" className="size-5" aria-hidden>{path}</svg></span>;
        return (
          <li key={name}>
            {url
              ? <a href={url} target="_blank" rel="noreferrer" aria-label={name} className="block rounded-full hover:opacity-80">{icon}</a>
              : <span role="img" aria-label={name + ' (coming soon)'} title={name + ' (coming soon)'} className="block">{icon}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export function SiteFooter() {
  const link = 'inline-flex min-h-11 items-center px-3 text-sm text-white/80 hover:text-white hover:underline';
  return (
    <footer className="border-t border-white/10 bg-deep py-6 text-white">
      <Wrap className="flex flex-wrap items-center justify-between gap-4">
        <p className="flex items-center gap-2.5 text-lg font-bold"><Logo />PMC SMART TRACK</p>
        <nav aria-label="Footer" className="flex flex-wrap items-center">
          <a href={page('about')} className={link}>About Us</a>
          <a href={page('contact')} className={link}>Contact Us</a>
          <a href={HOME + '#features'} className={link}>Features</a>
          <a href={HOME + '#pricing'} className={link}>Pricing</a>
          <a href={page('privacy')} className={link}>Privacy Policy</a>
          <a href={page('terms')} className={link}>Terms &amp; Conditions</a>
        </nav>
        <Social />
        <p className="text-xs text-white/70">© {new Date().getFullYear()} PMC SMART TRACK. All rights reserved.<br />A product of {COMPANY.name}.</p>
      </Wrap>
    </footer>
  );
}

/** A public content page: header, title band, content, footer. */
export function SitePage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = title + ' | PMC SMART TRACK';
  }, [title]);
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="bg-[linear-gradient(180deg,#d6ecfb,#f4faff)] py-8">
        <Wrap>
          <h1 className="text-[clamp(1.75rem,3.4vw,2.5rem)] leading-tight font-extrabold tracking-tight text-deep">{title}</h1>
          <p className="mt-2 max-w-[70ch] font-medium">{intro}</p>
        </Wrap>
      </div>
      <main className="flex-1 py-8">{children}</main>
      <SiteFooter />
    </div>
  );
}

/** A form page (sign up, sign in): the same header and footer around one centred card. */
export function FormPage({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex min-h-full flex-col">
        <SiteHeader />
        <main className="relative grid flex-1 place-items-center overflow-hidden bg-[linear-gradient(180deg,#d6ecfb,#f4faff)] px-4 py-10 dark:bg-none">{children}</main>
        <SiteFooter />
      </div>
    </div>
  );
}
