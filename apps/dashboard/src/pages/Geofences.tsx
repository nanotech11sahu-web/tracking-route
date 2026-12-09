import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Circle, Hexagon, MapPinned, Plus, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { humanize } from '@/lib/format';
import type { Geofence } from '@/lib/types';
import { isAdmin, useAuth } from '@/stores/auth';
import { MapCircle, MapMarker, MapPolygon, MapPolyline, MapView, type LatLng, type MapHandle } from '@/maps';
import { Badge, Button, Confirm, Empty, Field, Input, Page, PageHeader, Segmented, Select, Skeleton, Switch, cx } from '@/components/ui';
import { dotHtml } from './live/markers';

type Kind = Geofence['type'];
type Shape = Geofence['shapeType'];
interface Draft { id?: string; name: string; type: Kind; shape: Shape; points: LatLng[]; center: LatLng | null; radiusM: number; active: boolean }

const COLOR: Record<Kind, string> = { OFFICE: 'var(--accent)', ZONE: 'var(--stopped)', RESTRICTED: 'var(--crit)' };
const HELP: Record<Kind, string> = {
  OFFICE: 'Punch-in can be limited to this area.',
  ZONE: 'A working area. Leaving it during duty raises an alert.',
  RESTRICTED: 'Entering it during duty raises an alert.',
};

const ringOf = (g: Geofence): LatLng[] => (g.geometry.coordinates?.[0] ?? []).map(([lng, lat]) => [lat, lng] as LatLng);

export function GeofencesPage() {
  const me = useAuth((s) => s.me);
  const admin = isAdmin(me);
  const qc = useQueryClient();
  const map = useRef<MapHandle>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [del, setDel] = useState<Geofence | null>(null);
  const [err, setErr] = useState('');
  const q = useQuery({ queryKey: ['geofences'], queryFn: () => api.get<Geofence[]>('/admin/geofences') });
  const list = q.data ?? [];

  useEffect(() => {
    const pts = list.flatMap((g) => (g.shapeType === 'CIRCLE' ? [[g.geometry.lat!, g.geometry.lng!] as LatLng] : ringOf(g)));
    if (pts.length) map.current?.fitBounds(pts, 48, 16);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  const open = (g: Geofence) => {
    setErr('');
    setDraft({ id: g.id, name: g.name, type: g.type, shape: g.shapeType, points: ringOf(g).slice(0, -1), center: g.shapeType === 'CIRCLE' ? [g.geometry.lat!, g.geometry.lng!] : null, radiusM: g.geometry.radiusM ?? 200, active: g.active });
    const pts = g.shapeType === 'CIRCLE' ? [[g.geometry.lat!, g.geometry.lng!] as LatLng] : ringOf(g);
    map.current?.fitBounds(pts, 80, 16);
  };
  const startNew = () => {
    setErr('');
    setDraft({ name: '', type: 'ZONE', shape: 'POLYGON', points: [], center: null, radiusM: 200, active: true });
  };
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const onMapClick = (lat: number, lng: number) => {
    if (!draft || !admin) return;
    if (draft.shape === 'CIRCLE') set('center', [lat, lng]);
    else set('points', [...draft.points, [lat, lng]]);
  };

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const r7 = (n: number) => Math.round(n * 1e7) / 1e7;
      const geometry = d.shape === 'CIRCLE' ? { lat: r7(d.center![0]), lng: r7(d.center![1]), radiusM: d.radiusM } : { coordinates: [[...d.points, d.points[0]].map(([la, ln]) => [r7(ln), r7(la)])] };
      const body = { name: d.name.trim(), type: d.type, shapeType: d.shape, geometry, active: d.active };
      return d.id ? api.patch<Geofence>(`/admin/geofences/${d.id}`, body) : api.post<Geofence>('/admin/geofences', body);
    },
    onSuccess: (_, d) => {
      toast.success(d.id ? 'Geofence saved' : 'Geofence created');
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['geofences'] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const toggle = useMutation({
    mutationFn: (g: Geofence) => api.patch(`/admin/geofences/${g.id}`, { active: !g.active }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['geofences'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/admin/geofences/${id}`),
    onSuccess: () => {
      toast.success('Geofence deleted');
      setDel(null);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['geofences'] });
    },
  });

  const submit = () => {
    if (!draft) return;
    if (draft.name.trim().length < 2) return setErr('Give the geofence a name');
    if (draft.shape === 'POLYGON' && draft.points.length < 3) return setErr('Click at least 3 points on the map');
    if (draft.shape === 'CIRCLE' && !draft.center) return setErr('Click the map to set the centre');
    setErr('');
    save.mutate(draft);
  };

  const drawing = !!draft && admin;
  const hint = !draft ? null : draft.shape === 'CIRCLE' ? (draft.center ? 'Click again to move the centre' : 'Click the map to set the centre') : draft.points.length < 3 ? `Click to add corners (${draft.points.length}/3 minimum)` : `${draft.points.length} corners. Keep clicking to add more`;

  return (
    <Page wide>
      <PageHeader title="Geofences" description="Offices, working zones and no-go areas. Alerts fire when people cross these lines on duty." actions={admin && <Button variant="primary" onClick={startNew}><Plus className="size-4" />Draw geofence</Button>} />
      <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <AnimatePresence mode="wait">
            {draft ? (
              <motion.form key={draft.id ?? 'new'} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} className="panel flex flex-col gap-4 p-5" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <h2 className="font-semibold">{draft.id ? 'Edit geofence' : 'New geofence'}</h2>
                <Field label="Name" htmlFor="g-name"><Input id="g-name" autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} disabled={!admin} /></Field>
                <Field label="Type" htmlFor="g-type" hint={HELP[draft.type]}>
                  <Select id="g-type" value={draft.type} onChange={(e) => set('type', e.target.value as Kind)} disabled={!admin}>{(['OFFICE', 'ZONE', 'RESTRICTED'] as Kind[]).map((k) => <option key={k} value={k}>{humanize(k)}</option>)}</Select>
                </Field>
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">Shape</span>
                  <Segmented label="Shape" value={draft.shape} onChange={(v) => set('shape', v)} options={[{ value: 'POLYGON', label: 'Polygon' }, { value: 'CIRCLE', label: 'Circle' }]} />
                </div>
                {draft.shape === 'CIRCLE' ? (
                  <Field label={`Radius: ${draft.radiusM} m`} htmlFor="g-r"><input id="g-r" type="range" min={25} max={5000} step={25} value={draft.radiusM} onChange={(e) => set('radiusM', Number(e.target.value))} className="w-full accent-[var(--accent)]" /></Field>
                ) : (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" onClick={() => set('points', draft.points.slice(0, -1))} disabled={!draft.points.length}><Undo2 className="size-4" />Undo corner</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => set('points', [])} disabled={!draft.points.length}>Clear</Button>
                  </div>
                )}
                <label className="flex items-center justify-between text-sm">Active <Switch checked={draft.active} onChange={(v) => set('active', v)} label="Active" /></label>
                {err && <p role="alert" className="text-sm text-crit">{err}</p>}
                <div className="flex items-center justify-between gap-2 border-t border-line pt-4">
                  {draft.id && admin ? <Button type="button" variant="ghost" className="text-crit" onClick={() => setDel(list.find((g) => g.id === draft.id) ?? null)}><Trash2 className="size-4" />Delete</Button> : <span />}
                  <div className="flex gap-2"><Button type="button" onClick={() => setDraft(null)}>Cancel</Button>{admin && <Button type="submit" variant="primary" busy={save.isPending}>Save</Button>}</div>
                </div>
              </motion.form>
            ) : (
              <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} className="panel divide-y divide-line overflow-hidden">
                {q.isLoading ? Array.from({ length: 4 }, (_, i) => <div key={i} className="p-4"><Skeleton className="h-10" /></div>) : list.length === 0 ? (
                  <Empty icon={MapPinned} title="No geofences yet" body="Draw your office or a working zone to get crossing alerts." action={admin && <Button onClick={startNew}><Plus className="size-4" />Draw geofence</Button>} />
                ) : list.map((g) => (
                  <div key={g.id} role="button" tabIndex={0} onClick={() => open(g)} onKeyDown={(e) => e.key === 'Enter' && open(g)} className="flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors duration-150 hover:bg-accent-soft">
                    <span className="grid size-9 place-items-center rounded-md" style={{ background: `color-mix(in srgb, ${COLOR[g.type]} 14%, transparent)`, color: COLOR[g.type] }}>{g.shapeType === 'CIRCLE' ? <Circle className="size-4" /> : <Hexagon className="size-4" />}</span>
                    <div className="min-w-0 flex-1"><p className={cx('truncate font-medium', !g.active && 'text-ink-3')}>{g.name}</p><p className="text-xs text-ink-3">{humanize(g.type)}{g.shapeType === 'CIRCLE' ? ` · ${g.geometry.radiusM} m` : ''}</p></div>
                    {!g.active && <Badge>Paused</Badge>}
                    {admin && <span onClick={(e) => e.stopPropagation()}><Switch checked={g.active} onChange={() => toggle.mutate(g)} label={`${g.name} active`} /></span>}
                  </div>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className={cx('panel relative h-[560px] overflow-hidden lg:h-[calc(100vh-180px)]', drawing && 'ring-2 ring-accent')}>
          <MapView ref={map} center={[22.5, 79]} zoom={5} className="h-full w-full" onClick={onMapClick}>
            {list.filter((g) => g.id !== draft?.id).map((g) => g.shapeType === 'CIRCLE'
              ? <MapCircle key={g.id} center={[g.geometry.lat!, g.geometry.lng!]} radiusM={g.geometry.radiusM!} color={COLOR[g.type]} fillOpacity={g.active ? 0.14 : 0.04} dashed={!g.active} tooltip={g.name} />
              : <MapPolygon key={g.id} ring={ringOf(g)} color={COLOR[g.type]} fillOpacity={g.active ? 0.14 : 0.04} dashed={!g.active} tooltip={g.name} />)}
            {draft && draft.shape === 'CIRCLE' && draft.center && (
              <>
                <MapCircle center={draft.center} radiusM={draft.radiusM} color={COLOR[draft.type]} fillOpacity={0.2} />
                <MapMarker position={draft.center} glide={false} size={16} html={dotHtml(COLOR[draft.type], 16)} draggable={admin} onDragEnd={(la, ln) => set('center', [la, ln])} />
              </>
            )}
            {draft && draft.shape === 'POLYGON' && (
              <>
                {draft.points.length >= 3 ? <MapPolygon ring={[...draft.points, draft.points[0]]} color={COLOR[draft.type]} fillOpacity={0.2} /> : draft.points.length === 2 && <MapPolyline points={draft.points} color={COLOR[draft.type]} weight={2} dashed />}
                {draft.points.map((p, i) => (
                  <MapMarker key={i} position={p} glide={false} size={14} zIndex={1000} html={dotHtml(COLOR[draft.type], 14)} draggable={admin} tooltip={`Corner ${i + 1}`} onDragEnd={(la, ln) => set('points', draft.points.map((x, j) => (j === i ? [la, ln] : x)))} />
                ))}
              </>
            )}
          </MapView>
          <AnimatePresence>
            {drawing && hint && (
              <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="absolute top-3 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-ink px-4 py-2 text-sm text-canvas shadow-lg">{hint}</motion.div>
            )}
          </AnimatePresence>
          <div className="absolute bottom-3 left-3 z-[500] flex gap-3 rounded-md bg-raised/95 px-3 py-2 text-xs shadow">
            {(['OFFICE', 'ZONE', 'RESTRICTED'] as Kind[]).map((k) => <span key={k} className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: COLOR[k] }} />{humanize(k)}</span>)}
          </div>
        </div>
      </div>
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} danger title={`Delete ${del?.name ?? 'geofence'}?`} body="Alerts for this area stop right away. Past alerts stay in the inbox." confirmLabel="Delete geofence" busy={remove.isPending} onConfirm={() => del && remove.mutate(del.id)} />
    </Page>
  );
}
