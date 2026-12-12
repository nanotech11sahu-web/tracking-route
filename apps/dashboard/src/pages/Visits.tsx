import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { AnimatePresence, motion } from 'framer-motion';
import { ClipboardList, Download, Image as ImageIcon, List, Map as MapIcon, MapPin, X } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, qs } from '@/lib/api';
import { day, duration, istToday, shiftDay, time } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import type { Visit } from '@/lib/types';
import { PURPOSES, purposeLabel, RESULT_TONE, RESULTS, resultLabel } from '@/lib/visits';
import { useLive } from '@/stores/live';
import { useUi } from '@/stores/ui';
import { MapMarker, MapView, type MapHandle } from '@/maps';
import { DataTable, SearchInput } from '@/components/DataTable';
import { Pagination, usePaging } from '@/components/Pagination';
import { VisitCard } from '@/components/VisitCard';
import { Badge, Button, Drawer, Empty, IconButton, Input, Page, PageHeader, Segmented, Select, Switch } from '@/components/ui';

type State = 'all' | 'open' | 'closed';
type FollowUp = '' | 'due' | 'upcoming' | 'any';

const pinHtml = (n: number | string, color: string, on: boolean) =>
  `<div style="display:grid;place-items:center;width:${on ? 30 : 24}px;height:${on ? 30 : 24}px;border-radius:50%;background:${color};color:white;font-weight:700;font-size:11px;border:2px solid white;box-shadow:0 1px 3px rgba(0,0,0,.25)">${n}</div>`;

const name = (v: Visit) => v.businessName ?? v.clientName ?? 'Visit';
const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;

export function VisitsPage() {
  const [from, setFrom] = useState(shiftDay(istToday(), -6));
  const [to, setTo] = useState(istToday());
  const [employeeId, setEmployeeId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [result, setResult] = useState('');
  const [state, setState] = useState<State>('all');
  const [followUp, setFollowUp] = useState<FollowUp>('');
  const [flagged, setFlagged] = useState(false);
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'table' | 'map'>('table');
  const [cards, setCards] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const live = useLive((s) => s.employees);
  const map = useRef<MapHandle>(null);
  const s = useDebounced(search, 250);

  const filters = { from, to, employeeId, purpose, result, state: state === 'all' ? undefined : state, followUp, flagged: flagged || undefined, search: s };
  const pg = usePaging(filters);
  const q = useQuery({ queryKey: ['visits', filters, pg.page, pg.size], queryFn: () => api.page<Visit>('/admin/visits' + qs({ ...filters, limit: pg.size, page: pg.page })), placeholderData: keepPreviousData });
  const data = q.data?.data ?? [];
  const open = data.find((v) => v.id === openId) ?? null;
  const filtered = !!(employeeId || purpose || result || state !== 'all' || followUp || flagged || s);
  const reset = () => {
    setEmployeeId('');
    setPurpose('');
    setResult('');
    setState('all');
    setFollowUp('');
    setFlagged(false);
    setSearch('');
  };

  useEffect(() => {
    if (view !== 'map' || !data.length) return;
    // the map mounts lazily, so wait until it is ready before zooming to the visits
    let tries = 0;
    const t = setInterval(() => {
      if (map.current || ++tries > 40) {
        clearInterval(t);
        map.current?.fitBounds(data.map((v) => [v.checkInLat, v.checkInLng]), 48, 17);
      }
    }, 50);
    return () => clearInterval(t);
    // fit when the result set or view changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, view]);

  const exportXlsx = () => {
    const { flagged: _f, ...rest } = filters;
    void api.download('/admin/visits/export.xlsx' + qs({ ...rest, flagged })).catch((e: Error) => toast.error(e.message));
  };

  const gps = (lat: number | null, lng: number | null) =>
    lat !== null && lng !== null ? (
      <a href={mapsLink(lat, lng)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="whitespace-nowrap text-xs text-accent tabular-nums hover:underline">
        {lat.toFixed(5)}, {lng.toFixed(5)}
      </a>
    ) : '—';

  // Same order as the visit form: employee, client, date, check-in time/GPS/address/photo, purpose, check-out time/GPS, duration, result, follow-up, remarks.
  const columns = useMemo<Array<ColumnDef<Visit, unknown>>>(() => [
    {
      accessorKey: 'employeeName', header: 'Employee name & code',
      cell: ({ row }) => (
        <div className="flex flex-col whitespace-nowrap">
          <span>{row.original.employeeName}</span>
          <span className="text-xs text-ink-3">{row.original.employeeCode}</span>
        </div>
      ),
    },
    {
      id: 'business', header: 'Client name', accessorFn: name,
      cell: ({ row }) => (
        <div className="flex min-w-40 flex-col">
          <span className="font-medium">{name(row.original)}</span>
          {(row.original.businessMobile || row.original.businessContact) && <span className="text-xs text-ink-3">{[row.original.businessContact !== name(row.original) ? row.original.businessContact : null, row.original.businessMobile].filter(Boolean).join(' · ')}</span>}
        </div>
      ),
    },
    { id: 'date', header: 'Visit date', accessorFn: (v) => v.checkInAt, cell: ({ row }) => <span className="whitespace-nowrap">{day(row.original.checkInAt)}</span> },
    { id: 'in', header: 'Check-in time', accessorFn: (v) => v.checkInAt, cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{time(row.original.checkInAt)}</span> },
    { id: 'inGps', header: 'Check-in GPS', enableSorting: false, cell: ({ row }) => gps(row.original.checkInLat, row.original.checkInLng) },
    { accessorKey: 'checkInAddress', header: 'Check-in address', enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 min-w-48 text-xs text-ink-2">{row.original.checkInAddress ?? 'Finding address…'}</span> },
    {
      id: 'photo', header: 'Check-in photo', enableSorting: false,
      cell: ({ row }) => (row.original.photoKeys.length > 0 ? <IconButton label="View check-in photo" onClick={(e) => { e.stopPropagation(); setPhoto(row.original.photoKeys[0]); }}><ImageIcon className="size-4" /></IconButton> : '—'),
    },
    { accessorKey: 'purpose', header: 'Visit purpose', cell: ({ row }) => <span className="whitespace-nowrap">{purposeLabel(row.original.purpose) ?? '—'}</span> },
    { id: 'out', header: 'Check-out time', accessorFn: (v) => v.checkOutAt ?? '', cell: ({ row }) => (row.original.checkOutAt ? <span className="whitespace-nowrap tabular-nums">{time(row.original.checkOutAt)}</span> : <Badge tone="accent">At the shop</Badge>) },
    { id: 'outGps', header: 'Check-out GPS', enableSorting: false, cell: ({ row }) => gps(row.original.checkOutLat, row.original.checkOutLng) },
    { accessorKey: 'durationS', header: 'Total duration', cell: ({ row }) => (row.original.durationS !== null ? <span className="whitespace-nowrap">{duration(row.original.durationS)}</span> : '—') },
    {
      id: 'result', header: 'Visit result', accessorFn: (v) => v.result ?? v.outcome ?? '',
      cell: ({ row }) => {
        const l = resultLabel(row.original.result, row.original.outcome);
        return l ? <Badge tone={RESULT_TONE[row.original.result ?? row.original.outcome ?? ''] ?? 'neutral'}>{l}</Badge> : '—';
      },
    },
    {
      accessorKey: 'followUpDate', header: 'Follow-up date',
      cell: ({ row }) => {
        const d = row.original.followUpDate;
        if (!d) return '—';
        return <span className={`whitespace-nowrap ${d <= istToday() ? 'font-medium text-crit' : ''}`}>{day(d)}</span>;
      },
    },
    { accessorKey: 'remarks', header: 'Remarks', enableSorting: false, cell: ({ row }) => <span className="line-clamp-2 min-w-48 text-xs text-ink-2">{row.original.remarks || '—'}</span> },
  ], []);

  return (
    <Page wide>
      <PageHeader
        title="Visits"
        description="Every shop check-in and check-out from the app, with the purpose, result and follow-up."
        actions={
          <>
            <Segmented label="View" value={view} onChange={setView} options={[{ value: 'table', label: 'Table' }, { value: 'map', label: 'Map' }]} />
            <Button onClick={exportXlsx}><Download className="size-4" />Export Excel</Button>
          </>
        }
      />

      <div className="panel mb-3 flex flex-wrap items-center gap-2 p-3">
        <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="h-9 w-auto" />
        <span className="text-sm text-ink-3">to</span>
        <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="h-9 w-auto" />
        <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} aria-label="Employee" className="h-9 w-auto">
          <option value="">All employees</option>
          {Object.values(live).sort((a, b) => a.name.localeCompare(b.name)).map((e) => <option key={e.employeeId} value={e.employeeId}>{e.name} ({e.employeeCode})</option>)}
        </Select>
        <Select value={purpose} onChange={(e) => setPurpose(e.target.value)} aria-label="Purpose" className="h-9 w-auto">
          <option value="">Any purpose</option>
          {Object.entries(PURPOSES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Select value={result} onChange={(e) => setResult(e.target.value)} aria-label="Result" className="h-9 w-auto">
          <option value="">Any result</option>
          {Object.entries(RESULTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
        <Select value={followUp} onChange={(e) => setFollowUp(e.target.value as FollowUp)} aria-label="Follow-up" className="h-9 w-auto">
          <option value="">Any follow-up</option>
          <option value="due">Follow-up due (today or earlier)</option>
          <option value="upcoming">Follow-up upcoming</option>
          <option value="any">Has a follow-up date</option>
        </Select>
        <Segmented label="Visit state" value={state} onChange={setState} options={[{ value: 'all', label: 'All' }, { value: 'open', label: 'At the shop' }, { value: 'closed', label: 'Completed' }]} />
        <label className="flex items-center gap-2 text-sm"><Switch checked={flagged} onChange={setFlagged} label="Flagged only" />Flagged only</label>
        {view === 'map' && <label className="flex items-center gap-2 text-sm"><Switch checked={cards} onChange={setCards} label="Visit details on map" />Visit details on map</label>}
        {filtered && <Button size="sm" variant="ghost" onClick={reset}>Clear filters</Button>}
      </div>

      {view === 'table' ? (
        <DataTable
          data={data}
          columns={columns}
          loading={q.isLoading}
          onRowClick={(v) => setOpenId(v.id)}
          getRowId={(r) => r.id}
          rowClass={(r) => (r.id === openId ? 'bg-accent-soft' : r.flags.length ? 'bg-[color-mix(in_srgb,var(--warn)_6%,transparent)]' : undefined)}
          toolbar={<SearchInput value={search} onChange={setSearch} placeholder="Search business, mobile or employee" />}
          empty={<Empty icon={ClipboardList} title={filtered ? 'No visits match these filters' : 'No visits in these dates'} body={filtered ? 'Clear the filters or widen the dates.' : 'Visits appear here as soon as employees check in at a shop.'} action={filtered && <Button onClick={reset}>Clear filters</Button>} />}
          unit="visits"
          paging={{ page: pg.page, pageSize: pg.size, total: q.data?.meta?.total ?? 0, onPage: pg.setPage, onPageSize: pg.setSize }}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="panel h-[620px] overflow-hidden">
            <MapView ref={map} center={[22.5, 79]} zoom={5} className="h-full w-full">
              {data.map((v, i) => (
                <MapMarker key={v.id} position={[v.checkInLat, v.checkInLng]} glide={false} size={v.id === openId ? 30 : 24} zIndex={v.id === openId ? 1000 : 0}
                  html={pinHtml(data.length - i, v.open ? 'var(--moving)' : 'var(--accent)', v.id === openId)}
                  tooltip={`${name(v)} · ${v.employeeName} · ${day(v.checkInAt)} ${time(v.checkInAt)}`}
                  cardSide={(['top', 'right', 'bottom', 'left'] as const)[i % 4]}
                  card={cards ? <VisitCard active={v.id === openId} onClick={() => setOpenId(v.id)} v={{ n: data.length - i, business: name(v), employee: `${v.employeeName} (${v.employeeCode})`, checkInAt: v.checkInAt, checkOutAt: v.checkOutAt, durationS: v.durationS, purpose: purposeLabel(v.purpose), result: resultLabel(v.result, v.outcome), resultCode: v.result ?? v.outcome, followUp: v.followUpDate ? day(v.followUpDate) : null, remarks: v.remarks, shopAddress: v.businessAddress, address: v.checkInAddress }} /> : undefined}
                  onClick={() => setOpenId(v.id)} />
              ))}
            </MapView>
          </div>
          <div className="panel max-h-[620px] overflow-y-auto">
            {data.length === 0 && <Empty icon={MapIcon} title="Nothing to show on the map" body="Change the dates or filters." />}
            <ul>
              {data.map((v, i) => (
                <li key={v.id}>
                  <button onClick={() => { setOpenId(v.id); map.current?.panTo(v.checkInLat, v.checkInLng, 17); }} className={`flex w-full cursor-pointer items-start gap-3 border-b border-line px-4 py-3 text-left text-sm hover:bg-accent-soft ${v.id === openId ? 'bg-accent-soft' : ''}`}>
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: v.open ? 'var(--moving)' : 'var(--accent)' }}>{data.length - i}</span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{name(v)}</span>
                      <span className="block text-xs text-ink-3">{v.employeeName} · {day(v.checkInAt)}, {time(v.checkInAt)}{v.checkOutAt ? `–${time(v.checkOutAt)}` : ''}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel px-4 py-2.5 xl:col-span-2">
            <Pagination page={pg.page} pageSize={pg.size} total={q.data?.meta?.total ?? 0} onPage={pg.setPage} onPageSize={pg.setSize} unit="visits" />
          </div>
        </div>
      )}

      <VisitDrawer visit={open} onClose={() => setOpenId(null)} onPhoto={setPhoto} />
      <Lightbox k={photo} onClose={() => setPhoto(null)} />
    </Page>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 border-b border-line py-2.5 text-sm last:border-0">
      <dt className="text-ink-3">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function VisitDrawer({ visit: v, onClose, onPhoto }: { visit: Visit | null; onClose: () => void; onPhoto: (k: string) => void }) {
  const navigate = useNavigate();
  const setDate = useUi((s) => s.setDate);
  const photo = useQuery({ queryKey: ['file', v?.photoKeys[0]], queryFn: () => api.get<{ url: string }>(`/admin/files/${v!.photoKeys[0]}`), enabled: !!v?.photoKeys[0], retry: false });
  return (
    <Drawer open={!!v} onOpenChange={(o) => !o && onClose()} title={v ? name(v) : 'Visit'} description={v ? `${v.employeeName} (${v.employeeCode}) · ${day(v.checkInAt)}` : undefined} width="max-w-lg">
      {v && (
        <div className="grid gap-5">
          {v.photoKeys[0] && (
            <button onClick={() => onPhoto(v.photoKeys[0])} className="block cursor-zoom-in overflow-hidden rounded-lg border border-line bg-raised" aria-label="Open the check-in photo">
              {photo.data ? <img src={photo.data.url} alt={`Check-in photo at ${name(v)}`} className="max-h-64 w-full object-cover" /> : <p className="p-6 text-center text-sm text-ink-3">{photo.isError ? 'The photo could not be loaded.' : 'Loading photo'}</p>}
            </button>
          )}
          <dl>
            <Row label="Business">{name(v)}{v.businessContact && v.businessContact !== name(v) ? ` (${v.businessContact})` : ''}</Row>
            {v.businessMobile && <Row label="Mobile"><a className="text-accent underline-offset-2 hover:underline" href={`tel:${v.businessMobile}`}>{v.businessMobile}</a></Row>}
            {v.businessAddress && <Row label="Shop address">{v.businessAddress}</Row>}
            <Row label="Purpose">{purposeLabel(v.purpose) ?? '—'}</Row>
            <Row label="Check-in">{time(v.checkInAt)}</Row>
            <Row label="Check-in place">
              {v.checkInAddress ?? 'Address not found yet'}
              <a className="mt-0.5 flex items-center gap-1 text-xs text-accent hover:underline" href={mapsLink(v.checkInLat, v.checkInLng)} target="_blank" rel="noreferrer"><MapPin className="size-3" />Open in Google Maps</a>
            </Row>
            <Row label="Check-out">{v.checkOutAt ? time(v.checkOutAt) : <Badge tone="accent">Still at the shop</Badge>}</Row>
            {v.checkOutLat !== null && v.checkOutLng !== null && (
              <Row label="Check-out place">
                {v.checkOutAddress ?? 'Address not found yet'}
                <a className="mt-0.5 flex items-center gap-1 text-xs text-accent hover:underline" href={mapsLink(v.checkOutLat, v.checkOutLng)} target="_blank" rel="noreferrer"><MapPin className="size-3" />Open in Google Maps</a>
              </Row>
            )}
            <Row label="Duration">{v.durationS !== null ? duration(v.durationS) : '—'}</Row>
            <Row label="Result">{resultLabel(v.result, v.outcome) ?? '—'}</Row>
            <Row label="Follow-up date">{v.followUpDate ? day(v.followUpDate) : '—'}</Row>
            <Row label="Remarks">{v.remarks || '—'}</Row>
            {v.flags.length > 0 && <Row label="Flags"><div className="flex flex-wrap gap-1">{v.flags.map((f) => <Badge key={f} tone="warn">{f.charAt(0) + f.slice(1).toLowerCase().replace(/_/g, ' ')}</Badge>)}</div></Row>}
          </dl>
          <button
            onClick={() => { setDate(new Date(v.checkInAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })); void navigate({ to: '/employees/$id', params: { id: v.employeeId } }); }}
            className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-accent hover:underline"
          >
            <List className="size-4" />See it on {v.employeeName}'s route for that day
          </button>
        </div>
      )}
    </Drawer>
  );
}

function Lightbox({ k, onClose }: { k: string | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['file', k], queryFn: () => api.get<{ url: string }>(`/admin/files/${k}`), enabled: !!k, retry: false });
  return (
    <AnimatePresence>
      {k && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="fixed inset-0 z-[1500] grid place-items-center bg-ink/75 p-6" onClick={onClose} role="dialog" aria-label="Check-in photo">
          <button onClick={onClose} aria-label="Close photo" className="absolute top-4 right-4 grid size-10 cursor-pointer place-items-center rounded-full bg-raised"><X className="size-5" /></button>
          <div onClick={(e) => e.stopPropagation()}>
            {q.data ? <img src={q.data.url} alt="Check-in photo" className="max-h-[80vh] rounded-lg" /> : <p className="text-white">{q.isError ? 'This photo could not be loaded.' : 'Loading photo'}</p>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
