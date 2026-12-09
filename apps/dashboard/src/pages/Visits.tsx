import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { AnimatePresence, motion } from 'framer-motion';
import { ClipboardList, Image as ImageIcon, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { api, qs } from '@/lib/api';
import { dateTime, duration, humanize, istToday, shiftDay } from '@/lib/format';
import type { Visit } from '@/lib/types';
import { useLive } from '@/stores/live';
import { MapCircle, MapMarker, MapView, type MapHandle } from '@/maps';
import { DataTable } from '@/components/DataTable';
import { Badge, Empty, IconButton, Input, Page, PageHeader, Select, Switch } from '@/components/ui';
import { dotHtml } from './live/markers';

const OUTCOMES = ['INTERESTED', 'NOT_INTERESTED', 'FOLLOW_UP', 'ORDER', 'OTHER'];

export function VisitsPage() {
  const [from, setFrom] = useState(shiftDay(istToday(), -6));
  const [to, setTo] = useState(istToday());
  const [employeeId, setEmployeeId] = useState('');
  const [outcome, setOutcome] = useState('');
  const [flagged, setFlagged] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [photos, setPhotos] = useState<string[] | null>(null);
  const live = useLive((s) => s.employees);
  const map = useRef<MapHandle>(null);
  const q = useQuery({ queryKey: ['visits', from, to, employeeId, outcome, flagged], queryFn: () => api.page<Visit>('/admin/visits' + qs({ from, to, employeeId, outcome, flagged: flagged || undefined, limit: 100 })) });
  const data = q.data?.data ?? [];
  const focus = (v: Visit) => {
    setActive(v.id);
    map.current?.panTo(v.checkInLat, v.checkInLng, 16);
  };

  const columns = useMemo<Array<ColumnDef<Visit, unknown>>>(() => [
    { accessorKey: 'checkInAt', header: 'When', cell: ({ row }) => <span className="whitespace-nowrap">{dateTime(row.original.checkInAt)}</span> },
    { accessorKey: 'employeeName', header: 'Employee' },
    { accessorKey: 'clientName', header: 'Client', cell: ({ row }) => <span>{row.original.clientName}{row.original.clientVerified === false && <Badge tone="warn">New</Badge>}</span> },
    { accessorKey: 'durationS', header: 'Length', cell: ({ row }) => (row.original.durationS !== null ? duration(row.original.durationS) : <Badge tone="accent">In progress</Badge>) },
    { accessorKey: 'outcome', header: 'Outcome', cell: ({ row }) => (row.original.outcome ? humanize(row.original.outcome) : '—') },
    { id: 'flags', header: 'Flags', cell: ({ row }) => <div className="flex flex-wrap gap-1">{row.original.flags.map((f) => <Badge key={f} tone="crit">{humanize(f)}</Badge>)}</div> },
    { id: 'photos', header: () => <span className="sr-only">Photos</span>, cell: ({ row }) => row.original.photoKeys.length > 0 && <IconButton label="View photos" onClick={(e) => { e.stopPropagation(); setPhotos(row.original.photoKeys); }}><ImageIcon className="size-4" /></IconButton> },
  ], []);

  return (
    <Page wide>
      <PageHeader title="Visits" description="Client check-ins from the app. Flagged visits need a second look." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" className="h-9 w-auto" />
        <Input type="date" value={to} min={from} max={istToday()} onChange={(e) => setTo(e.target.value)} aria-label="To" className="h-9 w-auto" />
        <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Employee" className="h-9 w-auto"><option value="">Everyone</option>{Object.values(live).map((e) => <option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}</Select>
        <Select value={outcome} onChange={(e) => setOutcome(e.target.value)} aria-label="Outcome" className="h-9 w-auto"><option value="">Any outcome</option>{OUTCOMES.map((o) => <option key={o} value={o}>{humanize(o)}</option>)}</Select>
        <label className="flex items-center gap-2 text-sm"><Switch checked={flagged} onChange={setFlagged} label="Flagged only" /> Flagged only</label>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <DataTable data={data} columns={columns} loading={q.isLoading} onRowClick={focus} getRowId={(r) => r.id} rowClass={(r) => (r.id === active ? 'bg-accent-soft' : r.flags.length ? 'bg-[color-mix(in_srgb,var(--crit)_5%,transparent)]' : undefined)}
          empty={<Empty icon={ClipboardList} title="No visits in this range" body="Widen the dates or clear the filters." />} footer={<span>{data.length} visits{q.data?.meta?.nextCursor ? ' (first 100 shown)' : ''}</span>} />
        <div className="panel h-[480px] overflow-hidden xl:sticky xl:top-4 xl:h-[640px]">
          <MapView ref={map} center={[22.5, 79]} zoom={5} className="h-full w-full">
            {data.map((v) => (
              <div key={v.id}>
                {v.clientLat !== null && v.clientLng !== null && <MapCircle center={[v.clientLat, v.clientLng]} radiusM={v.clientRadiusM ?? 100} color={v.flags.includes('FAR_FROM_CLIENT') ? 'var(--crit)' : 'var(--accent)'} fillOpacity={0.08} dashed />}
                <MapMarker position={[v.checkInLat, v.checkInLng]} glide={false} size={v.id === active ? 20 : 14} zIndex={v.id === active ? 1000 : 0} html={dotHtml(v.flags.length ? 'var(--crit)' : 'var(--accent)', v.id === active ? 20 : 14)} tooltip={`${v.employeeName} at ${v.clientName}`} onClick={() => setActive(v.id)} />
              </div>
            ))}
          </MapView>
        </div>
      </div>
      <Lightbox keys={photos} onClose={() => setPhotos(null)} />
    </Page>
  );
}

function Lightbox({ keys, onClose }: { keys: string[] | null; onClose: () => void }) {
  const [i, setI] = useState(0);
  const k = keys?.[i];
  const q = useQuery({ queryKey: ['file', k], queryFn: () => api.get<{ url: string }>(`/admin/files/${k}`), enabled: !!k, retry: false });
  return (
    <AnimatePresence>
      {keys && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="fixed inset-0 z-[1500] grid place-items-center bg-ink/75 p-6" onClick={onClose} role="dialog" aria-label="Visit photos">
          <button onClick={onClose} aria-label="Close photos" className="absolute top-4 right-4 grid size-10 cursor-pointer place-items-center rounded-full bg-raised"><X className="size-5" /></button>
          <div onClick={(e) => e.stopPropagation()} className="flex flex-col items-center gap-3">
            {q.data ? <img src={q.data.url} alt={`Visit photo ${i + 1}`} className="max-h-[75vh] rounded-lg" /> : <p className="text-white">{q.isError ? 'This photo could not be loaded.' : 'Loading photo'}</p>}
            {keys.length > 1 && <div className="flex gap-2">{keys.map((_, j) => <button key={j} onClick={() => setI(j)} aria-label={`Photo ${j + 1}`} className={`size-2.5 cursor-pointer rounded-full ${j === i ? 'bg-white' : 'bg-white/40'}`} />)}</div>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
