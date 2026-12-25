import logoUrl from '../../assets/logo.png';
import * as DM from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Outlet, useNavigate, useRouterState } from '@tanstack/react-router';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, ChevronLeft, ChevronRight, LogOut, Moon, PanelLeft, Search, Sun } from 'lucide-react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { useAccount } from '@/lib/account';
import { api, tokens } from '@/lib/api';
import { ago, istToday, roleLabel, shiftDay } from '@/lib/format';
import { liveSocket } from '@/lib/socket';
import type { Alert } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { useLive } from '@/stores/live';
import { useUi } from '@/stores/ui';
import { Blocked, TrialBanner } from './Access';
import { CommandPalette } from './CommandPalette';
import { NAV } from './nav';
import { cx, IconButton, Severity, Tip } from '../ui';

function useOpenAlerts() {
  const v = useLive((s) => s.alertsVersion);
  return useQuery({ queryKey: ['alerts-open', v], queryFn: () => api.page<Alert>('/admin/alerts?status=OPEN&limit=20'), refetchInterval: 60000 });
}

function ConnectionDot() {
  const conn = useLive((s) => s.conn);
  const map = { live: ['var(--moving)', 'Live updates connected'], connecting: ['var(--warn)', 'Connecting to live updates'], reconnecting: ['var(--warn)', 'Reconnecting to live updates'], polling: ['var(--offline)', 'Live socket unavailable, refreshing every 10 s'] } as const;
  const [color, label] = map[conn];
  return (
    <Tip label={label}>
      <span className="flex items-center gap-2 rounded-md px-2 py-1 text-xs text-ink-2" role="status" aria-live="polite">
        <span className="relative flex size-2.5">
          {conn === 'live' && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: color }} />}
          <span className="relative size-2.5 rounded-full" style={{ background: color }} />
        </span>
        <span className="hidden md:inline">{conn === 'live' ? 'Live' : conn === 'polling' ? 'Polling' : 'Connecting'}</span>
      </span>
    </Tip>
  );
}

function AlertBell() {
  const q = useOpenAlerts();
  const count = q.data?.data.length ?? 0;
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button aria-label={`Open alerts: ${count}`} className="relative grid size-9 cursor-pointer place-items-center rounded-md text-ink-2 hover:bg-accent-soft hover:text-ink">
          <Bell className="size-4" />
          <AnimatePresence>
            {count > 0 && (
              <motion.span key={count} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.2 }} className="absolute -top-0.5 -right-0.5 grid min-w-4 place-items-center rounded-full bg-crit px-1 text-[10px] font-bold text-white">
                {count >= 20 ? '20+' : count}
              </motion.span>
            )}
          </AnimatePresence>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="panel z-[1100] w-[min(92vw,380px)] overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-medium">Open alerts</p>
            <Link to="/alerts" className="text-sm text-accent hover:underline">Open alert inbox</Link>
          </div>
          <div className="hairline max-h-96 overflow-y-auto">
            {count === 0 && <p className="px-4 py-8 text-center text-sm text-ink-2">No open alerts. New ones appear here as they happen.</p>}
            {q.data?.data.map((a) => (
              <Link key={a.id} to="/employees/$id" params={{ id: a.employeeId }} className="block px-4 py-3 hover:bg-accent-soft">
                <div className="flex items-center justify-between">
                  <Severity level={a.severity} />
                  <span className="text-xs text-ink-3">{ago(a.createdAt)}</span>
                </div>
                <p className="mt-1 text-sm"><span className="font-medium">{a.employeeName}</span> {a.message}</p>
              </Link>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DatePicker() {
  const { date, setDate } = useUi();
  const today = istToday();
  return (
    <div className="flex items-center rounded-md border border-line bg-raised">
      <IconButton label="Previous day" onClick={() => setDate(shiftDay(date, -1))} className="size-8">
        <ChevronLeft className="size-4" />
      </IconButton>
      <input type="date" aria-label="Date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-8 w-[8.5rem] bg-transparent text-center text-sm text-ink outline-none" />
      <IconButton label="Next day" disabled={date >= today} onClick={() => setDate(shiftDay(date, 1))} className="size-8 disabled:opacity-40">
        <ChevronRight className="size-4" />
      </IconButton>
    </div>
  );
}

export function AppShell() {
  const { me, logout } = useAuth();
  const { collapsed, toggleSidebar, theme, toggleTheme, setPalette } = useUi();
  const path = useRouterState({ select: (s) => s.location.pathname.replace(/^\/app/, '') || '/' });
  const navigate = useNavigate();
  const alerts = useOpenAlerts();
  const account = useAccount().data;
  const blocked = !!account && account.state !== 'OK';
  const qc = useQueryClient();

  useEffect(() => {
    tokens.onExpired(() => void qc.invalidateQueries({ queryKey: ['account'] }));
  }, [qc]);

  useEffect(() => {
    if (blocked) return;
    liveSocket.start();
    const off = liveSocket.on('export.ready', (p) => {
      if (p.userId && p.userId !== useAuth.getState().me?.id) return;
      if (p.status === 'FAILED') return void toast.error('Export failed', { description: String(p.fileName ?? '') });
      toast.success('Your export is ready', {
        description: String(p.fileName ?? ''),
        duration: 30000,
        action: { label: 'Download', onClick: () => void api.download(`/admin/exports/${p.exportId}/download`).catch((e: Error) => toast.error(e.message)) },
      });
    });
    return () => {
      off();
      liveSocket.stop();
    };
  }, [blocked]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette(true);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') toggleSidebar();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // Highlight only the most specific sidebar item, so /businesses/upload doesn't also light up Businesses.
  const best = NAV.flatMap((g) => g.items).map((i) => i.to).filter((to) => to !== '/' && (path === to || path.startsWith(to + '/'))).sort((a, b) => b.length - a.length)[0];
  const isActive = (to: string) => (to === '/' ? path === '/' : to === best || (!best && path.startsWith(to)));

  if (account && blocked) return <Blocked account={account} onLogout={() => void logout().then(() => navigate({ to: '/login' }))} />;

  return (
    <div className="flex h-full">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[2000] focus:rounded focus:bg-raised focus:px-3 focus:py-2">Skip to content</a>
      <motion.aside
        animate={{ width: collapsed ? 64 : 232 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="hidden shrink-0 flex-col overflow-hidden border-r border-line bg-surface md:flex"
      >
        <div className="flex h-14 items-center gap-2.5 px-4">
          <img src={logoUrl} alt="" width="32" height="32" className="size-8 shrink-0" />
          {!collapsed && <span className="text-base font-semibold tracking-tight whitespace-nowrap">PMC SMART TRACK</span>}
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-3" aria-label="Main">
          {NAV.map((g) => {
            const items = g.items.filter((i) => !i.roles || (me && i.roles.includes(me.role)));
            if (!items.length) return null;
            return (
              <div key={g.group}>
                {!collapsed && <p className="px-3 pb-1 text-xs text-ink-3">{g.group}</p>}
                {items.map((i) => {
                  const active = isActive(i.to);
                  const n = i.badge === 'alerts' ? alerts.data?.data.length ?? 0 : 0;
                  const link = (
                    <Link to={i.to} className={cx('relative flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors duration-150', active ? 'text-ink' : 'text-ink-2 hover:text-ink hover:bg-accent-soft')} aria-current={active ? 'page' : undefined}>
                      {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-md bg-accent-soft" transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} />}
                      {active && <motion.span layoutId="nav-bar" className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-accent" transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} />}
                      <i.icon className={cx('relative size-4 shrink-0', active && 'text-accent')} aria-hidden />
                      {!collapsed && <span className="relative flex-1 truncate">{i.label}</span>}
                      {n > 0 && <span className={cx('relative grid min-w-5 place-items-center rounded-full bg-crit px-1.5 text-[10px] font-bold text-white', collapsed && 'absolute top-1 right-1 min-w-4 px-1')}>{n >= 20 ? '20+' : n}</span>}
                    </Link>
                  );
                  return <div key={i.to}>{collapsed ? <Tip label={i.label} side="right">{link}</Tip> : link}</div>;
                })}
              </div>
            );
          })}
        </nav>
        <div className="border-t border-line p-2">
          <IconButton label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} kbd="Ctrl \" onClick={toggleSidebar}>
            <PanelLeft className="size-4" />
          </IconButton>
        </div>
      </motion.aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:px-4">
          <MobileNav />
          <button onClick={() => setPalette(true)} className="flex h-9 w-full min-w-0 max-w-xs cursor-pointer items-center gap-2 rounded-md border border-line bg-raised px-3 text-sm text-ink-3 hover:border-line-strong">
            <Search className="size-4" aria-hidden />
            <span className="flex-1 truncate text-left">Find an employee or page</span>
            <kbd className="hidden rounded border border-line px-1.5 text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <div className="hidden lg:block">
              <DatePicker />
            </div>
            <ConnectionDot />
            <AlertBell />
            <IconButton label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </IconButton>
            <DM.Root>
              <DM.Trigger asChild>
                <button className="ml-1 grid size-8 cursor-pointer place-items-center rounded-full bg-accent text-xs font-semibold text-accent-ink" aria-label="Profile menu">
                  {me?.name.split(' ').map((w) => w[0]).join('').slice(0, 2)}
                </button>
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" sideOffset={8} className="panel z-[1100] min-w-52 p-1">
                  <div className="px-3 py-2">
                    <p className="text-sm font-medium">{me?.name}</p>
                    <p className="text-xs text-ink-3">{me && roleLabel(me.role)}</p>
                  </div>
                  <DM.Separator className="my-1 h-px bg-line" />
                  <DM.Item onSelect={() => navigate({ to: '/settings' })} className="cursor-pointer rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent-soft">Notification settings</DM.Item>
                  <DM.Item onSelect={() => void logout().then(() => navigate({ to: '/login' }))} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm text-crit outline-none data-[highlighted]:bg-accent-soft">
                    <LogOut className="size-4" /> Log out
                  </DM.Item>
                </DM.Content>
              </DM.Portal>
            </DM.Root>
          </div>
        </header>
        {account && <TrialBanner account={account} />}
        <div id="main" className="min-h-0 flex-1 overflow-y-auto">
          <Outlet />
        </div>
      </div>
      <CommandPalette />
    </div>
  );
}

function MobileNav() {
  const { me } = useAuth();
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <button className="grid size-9 cursor-pointer place-items-center rounded-md text-ink-2 hover:bg-accent-soft md:hidden" aria-label="Open navigation">
          <PanelLeft className="size-4" />
        </button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content align="start" sideOffset={8} className="panel z-[1100] w-60 p-1">
          {NAV.flatMap((g) => g.items)
            .filter((i) => !i.roles || (me && i.roles.includes(me.role)))
            .map((i) => (
              <DM.Item key={i.to} asChild>
                <Link to={i.to} className="flex items-center gap-3 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent-soft">
                  <i.icon className="size-4" /> {i.label}
                </Link>
              </DM.Item>
            ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
