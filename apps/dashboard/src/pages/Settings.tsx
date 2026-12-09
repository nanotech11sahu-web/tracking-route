import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, Clock, Database, Map as MapIcon, Radar, ShieldAlert } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { num } from '@/lib/format';
import { isAdmin, useAuth } from '@/stores/auth';
import { Badge, Button, Input, Page, PageHeader, Select, Skeleton, Switch, Textarea, cx } from '@/components/ui';

type S = Record<string, string | number | boolean | string[]>;
interface MapInfo { provider: string; usage: { month: string; calls: Record<string, number> }; geocoder: string; roads: string }
interface Prefs { email: boolean; minSeverity: 'INFO' | 'WARNING' | 'CRITICAL'; channels: Array<{ name: string; enabled: boolean }> }

type Def = { key: string; label: string; help: string; kind: 'num' | 'time' | 'bool' | 'list' | 'select' | 'text'; unit?: string; min?: number; max?: number; options?: string[] };
const GROUPS: Array<{ id: string; title: string; icon: typeof Clock; blurb: string; fields: Def[] }> = [
  {
    id: 'tracking', title: 'Tracking', icon: Radar, blurb: 'How often phones record and send location. Shorter intervals give smoother routes but use more battery.',
    fields: [
      { key: 'trackingIntervalSec', label: 'Moving interval', help: 'Time between points while moving.', kind: 'num', unit: 'sec', min: 60, max: 180 },
      { key: 'stationaryIntervalSec', label: 'Stationary interval', help: 'Time between points while standing still.', kind: 'num', unit: 'sec', min: 60, max: 600 },
      { key: 'minDisplacementM', label: 'Minimum movement', help: 'Points closer than this to the last one are skipped.', kind: 'num', unit: 'm', min: 0, max: 200 },
      { key: 'uploadIntervalSec', label: 'Upload every', help: 'Points are batched and sent on this schedule.', kind: 'num', unit: 'sec', min: 30, max: 900 },
      { key: 'maxBatchSize', label: 'Batch size', help: 'Most points sent in one upload.', kind: 'num', unit: 'points', min: 10, max: 500 },
      { key: 'maxAccuracyM', label: 'Accuracy cutoff', help: 'Points less accurate than this are kept but not counted in distance.', kind: 'num', unit: 'm', min: 10, max: 500 },
      { key: 'distanceMode', label: 'Distance from', help: 'Snapped follows roads, which needs a roads provider on the server.', kind: 'select', options: ['GPS', 'SNAPPED'] },
      { key: 'stopRadiusM', label: 'Stop radius', help: 'Staying inside this circle counts as a stop.', kind: 'num', unit: 'm', min: 20, max: 500 },
      { key: 'minStopMinutes', label: 'Minimum stop', help: 'Shorter pauses are not shown as stops.', kind: 'num', unit: 'min', min: 1, max: 60 },
      { key: 'visitRadiusM', label: 'Default visit radius', help: 'Used for new clients added from the app.', kind: 'num', unit: 'm', min: 25, max: 1000 },
    ],
  },
  {
    id: 'shifts', title: 'Shifts and attendance', icon: Clock, blurb: 'Working hours decide late marks, half days and the automatic punch-out.',
    fields: [
      { key: 'shiftStart', label: 'Shift starts', help: 'Punching in after this marks the day late.', kind: 'time' },
      { key: 'shiftEnd', label: 'Shift ends', help: 'Used for half-day calculation.', kind: 'time' },
      { key: 'autoPunchOutAt', label: 'Automatic punch-out', help: 'Anyone still on duty is punched out at this time.', kind: 'time' },
      { key: 'selfieRequiredOnPunchIn', label: 'Selfie on punch-in', help: 'Ask for a photo when starting the day.', kind: 'bool' },
      { key: 'selfieRequiredOnPunchOut', label: 'Selfie on punch-out', help: 'Ask for a photo when ending the day.', kind: 'bool' },
      { key: 'consentVersion', label: 'Consent version', help: 'Change this to ask everyone to accept the tracking notice again.', kind: 'text' },
    ],
  },
  {
    id: 'anticheat', title: 'Anti-cheat', icon: ShieldAlert, blurb: 'Catch fake GPS apps and tampered devices.',
    fields: [
      { key: 'blockRiskyDevices', label: 'Block risky devices', help: 'Refuse punch-in from rooted phones or phones with mock location on.', kind: 'bool' },
      { key: 'mockPackageList', label: 'Known fake GPS apps', help: 'One Android package name per line. Phones with these installed are flagged.', kind: 'list' },
      { key: 'minSupportedVersionCode', label: 'Oldest app version allowed', help: 'Older app builds must update before punching in.', kind: 'num', min: 0, max: 2000000000 },
    ],
  },
  {
    id: 'alerts', title: 'Alerts', icon: Bell, blurb: 'When the system raises an alert for a quiet phone.',
    fields: [{ key: 'noSignalMinutes', label: 'No signal after', help: 'An on-duty phone silent this long raises a No signal alert.', kind: 'num', unit: 'min', min: 2, max: 120 }],
  },
  {
    id: 'map', title: 'Map provider', icon: MapIcon, blurb: 'OpenStreetMap is free. Google Maps needs API keys set on the server.',
    fields: [{ key: 'mapProvider', label: 'Map tiles', help: 'Switching takes effect when the dashboard reloads.', kind: 'select', options: ['OSM', 'GOOGLE'] }],
  },
  {
    id: 'retention', title: 'Data retention', icon: Database, blurb: 'Old location points are removed automatically. Sessions, visits and reports stay.',
    fields: [{ key: 'retentionMonths', label: 'Keep raw points for', help: 'Whole months are dropped once older than this.', kind: 'num', unit: 'months', min: 1, max: 60 }],
  },
];

export function SettingsPage() {
  const me = useAuth((s) => s.me);
  const admin = isAdmin(me);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<S>('/admin/settings') });
  const mapQ = useQuery({ queryKey: ['map-info'], queryFn: () => api.get<MapInfo>('/admin/settings/map') });
  const [draft, setDraft] = useState<S | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [section, setSection] = useState(GROUPS[0].id);
  useEffect(() => { if (q.data && !draft) setDraft(q.data); }, [q.data, draft]);

  const changed = useMemo(() => {
    if (!draft || !q.data) return {};
    return Object.fromEntries(Object.entries(draft).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(q.data[k])));
  }, [draft, q.data]);
  const dirty = Object.keys(changed).length;

  const save = useMutation({
    mutationFn: () => api.put<{ settings: S; push: { sent: number } }>('/admin/settings', changed),
    onSuccess: (r) => {
      qc.setQueryData(['settings'], r.settings);
      setDraft(r.settings);
      setErrors({});
      void qc.invalidateQueries({ queryKey: ['map-config'] });
      toast.success('Settings saved', { description: r.push?.sent ? `Sent to ${r.push.sent} phones` : 'Phones pick up changes on their next sync' });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.length) setErrors(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      toast.error((e as Error).message);
    },
  });

  const set = (k: string, v: S[string]) => setDraft((d) => ({ ...(d ?? {}), [k]: v }));

  return (
    <Page>
      <PageHeader title="Settings" description={admin ? 'Company-wide rules for tracking, attendance and alerts. Phones receive changes within a minute.' : 'Only admins can change these. You can still set your own notifications.'} />
      <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="hidden lg:block">
          <ul className="sticky top-4 flex flex-col gap-0.5">
            {[...GROUPS, { id: 'notify', title: 'My notifications', icon: Bell }].map((g) => (
              <li key={g.id}>
                <a href={`#${g.id}`} onClick={() => setSection(g.id)} className={cx('relative flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors duration-150', section === g.id ? 'text-ink' : 'text-ink-2 hover:text-ink')}>
                  {section === g.id && <motion.span layoutId="settings-nav" className="absolute inset-0 -z-10 rounded-md bg-accent-soft" transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} />}
                  <g.icon className="size-4" />{g.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex flex-col gap-6 pb-24">
          {!draft ? Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-64" />) : GROUPS.map((g) => (
            <section key={g.id} id={g.id} className="panel scroll-mt-4" onMouseEnter={() => setSection(g.id)}>
              <header className="flex items-start gap-3 border-b border-line px-6 py-4">
                <g.icon className="mt-0.5 size-5 text-accent" />
                <div><h2 className="font-semibold">{g.title}</h2><p className="text-sm text-ink-2">{g.blurb}</p></div>
              </header>
              <div className="divide-y divide-line">
                {g.fields.map((f) => <Row key={f.key} def={f} value={draft[f.key]} error={errors[f.key]} disabled={!admin} changed={f.key in changed} onChange={(v) => set(f.key, v)} />)}
              </div>
              {g.id === 'map' && mapQ.data && (
                <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line px-6 py-4 text-sm text-ink-2">
                  <span>Geocoder: <b className="font-medium text-ink">{mapQ.data.geocoder}</b></span>
                  <span>Roads: <b className="font-medium text-ink">{mapQ.data.roads}</b></span>
                  <span>API calls in {mapQ.data.usage.month}: {Object.keys(mapQ.data.usage.calls).length ? Object.entries(mapQ.data.usage.calls).map(([k, v]) => <Badge key={k}>{k} {num(v)}</Badge>) : 'none yet'}</span>
                </div>
              )}
            </section>
          ))}
          <Notifications />
        </div>
      </div>

      <AnimatePresence>
        {admin && dirty > 0 && (
          <motion.div initial={{ y: 24, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 24, opacity: 0, transition: { duration: 0.15, ease: [0.7, 0, 0.84, 0] } }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-4 rounded-lg border border-line bg-ink px-5 py-3 text-canvas shadow-2xl">
            <span className="text-sm">{dirty} unsaved {dirty === 1 ? 'change' : 'changes'}</span>
            <Button size="sm" variant="ghost" className="text-canvas hover:bg-white/10 hover:text-canvas" onClick={() => { setDraft(q.data ?? null); setErrors({}); }}>Discard</Button>
            <Button size="sm" variant="primary" busy={save.isPending} onClick={() => save.mutate()}>Save changes</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </Page>
  );
}

function Row({ def, value, onChange, error, disabled, changed }: { def: Def; value: S[string] | undefined; onChange: (v: S[string]) => void; error?: string; disabled: boolean; changed: boolean }) {
  const id = 'set-' + def.key;
  let control: ReactNode;
  if (def.kind === 'bool') control = <Switch id={id} checked={!!value} onChange={onChange} label={def.label} />;
  else if (def.kind === 'select') control = <Select id={id} value={String(value)} onChange={(e) => onChange(e.target.value)} disabled={disabled} className="w-40">{def.options!.map((o) => <option key={o} value={o}>{o === 'OSM' ? 'OpenStreetMap' : o === 'GOOGLE' ? 'Google Maps' : o === 'SNAPPED' ? 'Snapped to roads' : o}</option>)}</Select>;
  else if (def.kind === 'list') control = <Textarea id={id} value={((value as string[]) ?? []).join('\n')} onChange={(e) => onChange(e.target.value.split('\n').map((s) => s.trim()).filter(Boolean))} disabled={disabled} className="w-72 font-mono text-xs" placeholder="com.lexa.fakegps" />;
  else if (def.kind === 'time') control = <Input id={id} type="time" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} disabled={disabled} className="w-32" />;
  else if (def.kind === 'text') control = <Input id={id} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} disabled={disabled} className="w-32" />;
  else control = (
    <div className="flex items-center gap-2">
      <Input id={id} type="number" min={def.min} max={def.max} value={String(value ?? '')} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} disabled={disabled} className="w-28 tabular-nums" aria-invalid={!!error} />
      {def.unit && <span className="w-14 text-sm text-ink-3">{def.unit}</span>}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
      <div className="max-w-md">
        <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">{def.label}{changed && <span className="size-1.5 rounded-full bg-accent" aria-label="changed" />}</label>
        <p className="text-sm text-ink-2">{def.help}{def.min !== undefined && def.kind === 'num' && def.max! < 1e6 ? ` Allowed ${def.min}–${def.max}.` : ''}</p>
        {error && <p role="alert" className="mt-1 text-xs text-crit">{error}</p>}
      </div>
      <fieldset disabled={disabled} className="contents">{control}</fieldset>
    </div>
  );
}

function Notifications() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-notify'], queryFn: () => api.get<Prefs>('/admin/me/notifications') });
  const m = useMutation({
    mutationFn: (p: Partial<Prefs>) => api.put<Prefs>('/admin/me/notifications', p),
    onSuccess: (d) => { qc.setQueryData(['my-notify'], d); toast.success('Notification preferences saved'); },
  });
  const email = q.data?.channels.find((c) => c.name === 'email');
  return (
    <section id="notify" className="panel scroll-mt-4">
      <header className="flex items-start gap-3 border-b border-line px-6 py-4">
        <Bell className="mt-0.5 size-5 text-accent" />
        <div><h2 className="font-semibold">My notifications</h2><p className="text-sm text-ink-2">Only for you. Alerts always appear in the inbox as well.</p></div>
      </header>
      {!q.data ? <div className="p-6"><Skeleton className="h-16" /></div> : (
        <div className="divide-y divide-line">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div>
              <p className="text-sm font-medium">Email me alerts</p>
              <p className="text-sm text-ink-2">{email?.enabled ? 'Sent to your sign-in email.' : 'Email is not set up on the server yet (SMTP_URL). Your choice is saved for later.'}</p>
            </div>
            <Switch checked={q.data.email} onChange={(v) => m.mutate({ email: v })} label="Email me alerts" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div><label htmlFor="min-sev" className="text-sm font-medium">Lowest severity</label><p className="text-sm text-ink-2">Alerts below this level are not emailed.</p></div>
            <Select id="min-sev" className="w-40" value={q.data.minSeverity} onChange={(e) => m.mutate({ minSeverity: e.target.value as Prefs['minSeverity'] })}>
              <option value="INFO">Info and above</option><option value="WARNING">Warning and above</option><option value="CRITICAL">Critical only</option>
            </Select>
          </div>
        </div>
      )}
    </section>
  );
}
