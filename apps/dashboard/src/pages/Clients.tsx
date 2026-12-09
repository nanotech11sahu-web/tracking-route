import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, Building2, Crosshair, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, qs } from '@/lib/api';
import { ago } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import type { Client } from '@/lib/types';
import { isAdmin, useAuth } from '@/stores/auth';
import { MapCircle, MapMarker, MapView, type MapHandle } from '@/maps';
import { DataTable, SearchInput } from '@/components/DataTable';
import { Badge, Button, Confirm, Empty, Field, Input, Page, PageHeader, Segmented } from '@/components/ui';
import { dotHtml } from './live/markers';

type Draft = { id?: string; name: string; phone: string; type: string; address: string; lat: number | null; lng: number | null; radiusM: number };
const blank: Draft = { name: '', phone: '', type: '', address: '', lat: null, lng: null, radiusM: 100 };

const pinHtml = (color: string) =>
  `<svg width="28" height="36" viewBox="0 0 28 36" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.18))"><path d="M14 35s12-11.2 12-21A12 12 0 0 0 2 14c0 9.8 12 21 12 21z" fill="${color}" stroke="white" stroke-width="2"/><circle cx="14" cy="14" r="4.5" fill="white"/></svg>`;

export function ClientsPage() {
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();
  const map = useRef<MapHandle>(null);
  const [search, setSearch] = useState('');
  const [verified, setVerified] = useState<'all' | 'true' | 'false'>('all');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [picking, setPicking] = useState(false);
  const [del, setDel] = useState<Client | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const s = useDebounced(search, 250);
  const q = useQuery({ queryKey: ['clients', s, verified], queryFn: () => api.page<Client>('/admin/clients' + qs({ search: s, verified: verified === 'all' ? undefined : verified, limit: 100 })) });
  const data = q.data?.data ?? [];
  const unverified = data.filter((c) => !c.verified).length;

  useEffect(() => {
    if (data.length && !draft) map.current?.fitBounds(data.map((c) => [c.lat, c.lng]), 48, 15);
    // fit only when the result set changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data]);

  const edit = (c: Client) => {
    setErrors({});
    setPicking(false);
    setDraft({ id: c.id, name: c.name, phone: c.phone ?? '', type: c.type ?? '', address: c.address ?? '', lat: c.lat, lng: c.lng, radiusM: c.radiusM });
    map.current?.panTo(c.lat, c.lng, 16);
  };
  const startNew = () => {
    setErrors({});
    setDraft({ ...blank });
    setPicking(true);
  };

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const body = { name: d.name.trim(), phone: d.phone || (d.id ? null : undefined), type: d.type || (d.id ? null : undefined), address: d.address || (d.id ? null : undefined), lat: round7(d.lat!), lng: round7(d.lng!), radiusM: d.radiusM };
      return d.id ? api.patch<Client>(`/admin/clients/${d.id}`, body) : api.post<Client>('/admin/clients', body);
    },
    onSuccess: (c, d) => {
      toast.success(d.id ? 'Client saved' : `${c.name} added`);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['clients'] });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.length) setErrors(Object.fromEntries(e.details.map((x) => [x.field, x.message])));
      toast.error((e as Error).message);
    },
  });
  const verify = useMutation({
    mutationFn: (id: string) => api.post(`/admin/clients/${id}/verify`),
    onSuccess: () => {
      toast.success('Client verified');
      void qc.invalidateQueries({ queryKey: ['clients'] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/admin/clients/${id}`),
    onSuccess: () => {
      toast.success('Client deleted');
      setDel(null);
      setDraft(null);
      void qc.invalidateQueries({ queryKey: ['clients'] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const submit = () => {
    if (!draft) return;
    const errs: Record<string, string> = {};
    if (draft.name.trim().length < 2) errs.name = 'Enter at least 2 characters';
    if (draft.phone && !/^[6-9]\d{9}$/.test(draft.phone)) errs.phone = 'Use a 10-digit mobile number';
    if (draft.lat === null) errs.location = 'Click the map to place the client';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate(draft);
  };

  const columns = useMemo<Array<ColumnDef<Client, unknown>>>(() => [
    { accessorKey: 'name', header: 'Client', cell: ({ row }) => <div className="flex flex-col"><span className="font-medium">{row.original.name}</span>{row.original.address && <span className="max-w-64 truncate text-xs text-ink-3">{row.original.address}</span>}</div> },
    { accessorKey: 'type', header: 'Type', cell: ({ getValue }) => (getValue() as string) || '—' },
    { accessorKey: 'verified', header: 'Status', cell: ({ row }) => (row.original.verified ? <Badge tone="good">Verified</Badge> : <Badge tone="warn">Added from app</Badge>) },
    { accessorKey: 'visitCount', header: 'Visits', cell: ({ getValue }) => <span className="tabular-nums">{getValue() as number}</span> },
    { accessorKey: 'lastVisitAt', header: 'Last visit', cell: ({ row }) => (row.original.lastVisitAt ? ago(row.original.lastVisitAt) : '—') },
    {
      id: 'act', header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => !row.original.verified && <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); verify.mutate(row.original.id); }}><BadgeCheck className="size-4" />Verify</Button>,
    },
  ], [verify]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  return (
    <Page wide>
      <PageHeader title="Clients" description="Shops, offices and sites your team visits. A visit counts when the check-in is inside the client's radius." actions={<Button variant="primary" onClick={startNew}><Plus className="size-4" />Add client</Button>} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <DataTable data={data} columns={columns} loading={q.isLoading} onRowClick={edit} getRowId={(r) => r.id} rowClass={(r) => (r.id === draft?.id ? 'bg-accent-soft' : undefined)}
          toolbar={<div className="flex flex-wrap items-center gap-2"><SearchInput value={search} onChange={setSearch} placeholder="Search name, phone or address" /><Segmented label="Verification" value={verified} onChange={setVerified} options={[{ value: 'all', label: 'All' }, { value: 'false', label: 'To verify', count: verified === 'all' ? unverified : undefined }, { value: 'true', label: 'Verified' }]} /></div>}
          empty={<Empty icon={Building2} title={search ? 'No clients match' : 'No clients yet'} body={search ? 'Try another name or clear the search.' : 'Add one here, or employees can add them from the app during a visit.'} action={!search && <Button onClick={startNew}><Plus className="size-4" />Add client</Button>} />}
          footer={<span>{data.length} clients</span>} />

        <div className="flex flex-col gap-3 xl:sticky xl:top-4">
          <div className={`panel relative h-[420px] overflow-hidden xl:h-[460px] ${picking ? 'ring-2 ring-accent' : ''}`}>
            <MapView ref={map} center={[22.5, 79]} zoom={5} className="h-full w-full" onClick={(lat, lng) => { if (draft && (picking || !draft.id)) { set('lat', lat); set('lng', lng); setPicking(false); setErrors((e) => ({ ...e, location: '' })); } }}>
              {data.filter((c) => c.id !== draft?.id).map((c) => (
                <MapMarker key={c.id} position={[c.lat, c.lng]} glide={false} size={14} html={dotHtml(c.verified ? 'var(--accent)' : 'var(--warn)', 14)} tooltip={c.name} onClick={() => edit(c)} />
              ))}
              {draft && draft.lat !== null && draft.lng !== null && (
                <>
                  <MapCircle center={[draft.lat, draft.lng]} radiusM={draft.radiusM} color="var(--accent)" fillOpacity={0.12} />
                  <MapMarker position={[draft.lat, draft.lng]} glide={false} size={28} zIndex={2000} html={pinHtml('#0B6E75')} draggable onDragEnd={(lat, lng) => { set('lat', lat); set('lng', lng); }} tooltip="Drag to move" />
                </>
              )}
            </MapView>
            <AnimatePresence>
              {picking && (
                <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="absolute top-3 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm text-canvas shadow-lg">
                  <Crosshair className="size-4" /> Click the map where the client is
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence mode="wait">
            {draft && (
              <motion.form key={draft.id ?? 'new'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} className="panel grid gap-4 p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
                <div className="flex items-center justify-between sm:col-span-2">
                  <h2 className="font-semibold">{draft.id ? 'Edit client' : 'New client'}</h2>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setPicking(true)}><Crosshair className="size-4" />{draft.lat === null ? 'Place on map' : 'Move pin'}</Button>
                </div>
                <Field label="Name" htmlFor="c-name" error={errors.name}><Input id="c-name" autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name} /></Field>
                <Field label="Phone" htmlFor="c-phone" error={errors.phone} hint="Optional"><Input id="c-phone" inputMode="numeric" maxLength={10} value={draft.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, ''))} aria-invalid={!!errors.phone} /></Field>
                <Field label="Type" htmlFor="c-type" hint="Like Retailer, Distributor, Clinic"><Input id="c-type" value={draft.type} onChange={(e) => set('type', e.target.value)} /></Field>
                <Field label="Address" htmlFor="c-addr"><Input id="c-addr" value={draft.address} onChange={(e) => set('address', e.target.value)} /></Field>
                <div className="sm:col-span-2">
                  <Field label={`Visit radius: ${draft.radiusM} m`} htmlFor="c-r" error={errors.location} hint={draft.lat !== null ? `${draft.lat.toFixed(5)}, ${draft.lng!.toFixed(5)} — drag the pin to fine-tune` : undefined}>
                    <input id="c-r" type="range" min={25} max={1000} step={5} value={draft.radiusM} onChange={(e) => set('radiusM', Number(e.target.value))} className="w-full accent-[var(--accent)]" />
                  </Field>
                </div>
                <div className="flex items-center justify-between gap-2 sm:col-span-2">
                  {draft.id && isAdmin(me) ? <Button type="button" variant="ghost" className="text-crit" onClick={() => setDel(data.find((c) => c.id === draft.id) ?? null)}><Trash2 className="size-4" />Delete</Button> : <span />}
                  <div className="flex gap-2">
                    <Button type="button" onClick={() => { setDraft(null); setPicking(false); }}>Cancel</Button>
                    <Button type="submit" variant="primary" busy={save.isPending}>{draft.id ? 'Save client' : 'Add client'}</Button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>
        </div>
      </div>
      <Confirm open={!!del} onOpenChange={(o) => !o && setDel(null)} danger title={`Delete ${del?.name ?? 'client'}?`} body="Past visits keep their record, but employees can no longer check in here." confirmLabel="Delete client" busy={remove.isPending} onConfirm={() => del && remove.mutate(del.id)} />
    </Page>
  );
}

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
