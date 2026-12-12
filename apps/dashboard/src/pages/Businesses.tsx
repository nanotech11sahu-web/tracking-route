import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Download, FileSpreadsheet, Plus, Store, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, qs } from '@/lib/api';
import { ago } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import type { Business } from '@/lib/types';
import { SOURCE_LABEL } from '@/lib/visits';
import { isAdmin, useAuth } from '@/stores/auth';
import { DataTable, SearchInput } from '@/components/DataTable';
import { Pagination, usePaging } from '@/components/Pagination';
import { Badge, Button, Drawer, Empty, Field, Input, Page, PageHeader, Segmented, Select, Switch } from '@/components/ui';

type Draft = { id?: string; name: string; contactName: string; sameAsName: boolean; mobile: string; address: string; city: string; pincode: string; category: string; isActive: boolean };
const blank: Draft = { name: '', contactName: '', sameAsName: false, mobile: '', address: '', city: '', pincode: '', category: '', isActive: true };

interface ImportJob { id: string; fileName: string; status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED'; totalRows: number; processedRows: number; created: number; skippedCount: number; skipped: Array<{ row: number; name: string; reason: string }>; error: string | null; createdAt: string | null; finishedAt: string | null }
interface Summary { total: number; active: number; excel: number; app: number; cities: string[] }

export function BusinessesUploadPage() {
  return <BusinessesPage startUpload />;
}

export function BusinessesPage({ startUpload = false }: { startUpload?: boolean } = {}) {
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState<'all' | 'EXCEL' | 'APP' | 'DASHBOARD'>('all');
  const [active, setActive] = useState<'true' | 'false' | ''>('true');
  const [city, setCity] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(startUpload);
  const s = useDebounced(search, 250);

  const summary = useQuery({ queryKey: ['businesses-summary'], queryFn: () => api.get<Summary>('/admin/businesses/summary') });
  const pg = usePaging([s, source, active, city]);
  const q = useQuery({
    queryKey: ['businesses', s, source, active, city, pg.page, pg.size],
    queryFn: () => api.page<Business>('/admin/businesses' + qs({ search: s, source: source === 'all' ? undefined : source, active, city, limit: pg.size, page: pg.page })),
    placeholderData: keepPreviousData,
  });
  const data = q.data?.data ?? [];
  const sum = summary.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['businesses'] });
    void qc.invalidateQueries({ queryKey: ['businesses-summary'] });
  };

  const edit = (b: Business) => {
    setErrors({});
    setDraft({ id: b.id, name: b.name, contactName: b.contactName ?? '', sameAsName: !!b.contactName && b.contactName === b.name, mobile: b.mobile ?? '', address: b.address ?? '', city: b.city ?? '', pincode: b.pincode ?? '', category: b.category ?? '', isActive: b.isActive });
  };

  const save = useMutation({
    mutationFn: (d: Draft) => {
      const opt = (v: string) => (v.trim() ? v.trim() : d.id ? null : undefined);
      const body = {
        name: d.name.trim(), sameAsName: d.sameAsName || undefined, contactName: d.sameAsName ? undefined : opt(d.contactName),
        mobile: opt(d.mobile), address: opt(d.address), city: opt(d.city), pincode: opt(d.pincode), category: opt(d.category), ...(d.id ? { isActive: d.isActive } : {}),
      };
      return d.id ? api.patch<Business>(`/admin/businesses/${d.id}`, body) : api.post<Business>('/admin/businesses', body);
    },
    onSuccess: (b, d) => {
      toast.success(d.id ? `${b.name} saved` : `${b.name} added`);
      setDraft(null);
      refresh();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.length) setErrors(Object.fromEntries(e.details.map((x) => [x.field, x.code === 'duplicate' ? e.message : x.message])));
      else toast.error((e as Error).message);
    },
  });

  const submit = () => {
    if (!draft) return;
    const errs: Record<string, string> = {};
    if (draft.name.trim().length < 2) errs.name = 'Enter at least 2 letters';
    const m = draft.mobile.replace(/\D/g, '');
    if (draft.mobile && !/^[6-9]\d{9}$/.test(m)) errs.mobile = 'Enter a 10-digit mobile number starting with 6, 7, 8 or 9';
    if (draft.pincode && !/^[1-9]\d{5}$/.test(draft.pincode)) errs.pincode = 'Pincode must be 6 digits';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate({ ...draft, mobile: m });
  };

  const columns = useMemo<Array<ColumnDef<Business, unknown>>>(() => [
    {
      accessorKey: 'name', header: 'Business',
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col">
          <span className="font-medium">{row.original.name}</span>
          {row.original.address && <span className="max-w-72 truncate text-xs text-ink-3">{row.original.address}</span>}
        </div>
      ),
    },
    { accessorKey: 'contactName', header: 'Contact', cell: ({ getValue }) => (getValue() as string) || '—' },
    { accessorKey: 'mobile', header: 'Mobile', cell: ({ getValue }) => <span className="tabular-nums">{(getValue() as string) || '—'}</span> },
    { accessorKey: 'city', header: 'City', cell: ({ getValue }) => (getValue() as string) || '—' },
    {
      accessorKey: 'source', header: 'Added from',
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span>{SOURCE_LABEL[row.original.source]}</span>
          {row.original.createdByName && <span className="text-xs text-ink-3">by {row.original.createdByName}</span>}
        </div>
      ),
    },
    { accessorKey: 'visitCount', header: 'Visits', cell: ({ getValue }) => <span className="tabular-nums">{getValue() as number}</span> },
    { accessorKey: 'lastVisitAt', header: 'Last visit', cell: ({ row }) => (row.original.lastVisitAt ? ago(row.original.lastVisitAt) : '—') },
    { accessorKey: 'isActive', header: 'Status', cell: ({ row }) => (row.original.isActive ? <Badge tone="good">Active</Badge> : <Badge>Deactivated</Badge>) },
  ], []);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const filtered = !!(s || source !== 'all' || city || active !== 'true');

  return (
    <Page wide>
      <PageHeader
        title="Businesses"
        description="Shops and companies your team visits. Upload them from Excel; employees can also add a shop from the app while standing there."
        actions={
          <>
            <Button onClick={() => void api.download('/admin/businesses/export.xlsx').catch((e: Error) => toast.error(e.message))}><Download className="size-4" />Export</Button>
            {isAdmin(me) && <Button onClick={() => setImporting(true)}><Upload className="size-4" />Upload Excel</Button>}
            <Button variant="primary" onClick={() => { setErrors({}); setDraft({ ...blank }); }}><Plus className="size-4" />Add business</Button>
          </>
        }
      />
      <DataTable
        data={data}
        columns={columns}
        loading={q.isLoading}
        onRowClick={edit}
        getRowId={(r) => r.id}
        rowClass={(r) => (r.id === draft?.id ? 'bg-accent-soft' : !r.isActive ? 'text-ink-3' : undefined)}
        toolbar={
          <div className="flex w-full flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, contact, mobile or address" />
            <Segmented label="Added from" value={source} onChange={setSource} options={[
              { value: 'all', label: 'All', count: sum?.total },
              { value: 'EXCEL', label: 'Excel', count: sum?.excel },
              { value: 'APP', label: 'App', count: sum?.app },
              { value: 'DASHBOARD', label: 'Dashboard' },
            ]} />
            <Select value={active} onChange={(e) => setActive(e.target.value as typeof active)} aria-label="Status" className="h-9 w-auto">
              <option value="true">Active</option>
              <option value="false">Deactivated</option>
              <option value="">Active and deactivated</option>
            </Select>
            {!!sum?.cities.length && (
              <Select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" className="h-9 w-auto">
                <option value="">All cities</option>
                {sum.cities.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            )}
          </div>
        }
        empty={
          <Empty
            icon={Store}
            title={filtered ? 'No businesses match' : 'No businesses yet'}
            body={filtered ? 'Change the search or filters.' : 'Upload your list from Excel, or add one here. Employees can also add a shop from the app.'}
            action={!filtered && isAdmin(me) && <Button onClick={() => setImporting(true)}><Upload className="size-4" />Upload Excel</Button>}
          />
        }
        unit="businesses"
        paging={{ page: pg.page, pageSize: pg.size, total: q.data?.meta?.total ?? 0, onPage: pg.setPage, onPageSize: pg.setSize }}
        footer={sum ? <span>{sum.active} active of {sum.total} businesses</span> : undefined}
      />

      <Drawer
        open={!!draft}
        onOpenChange={(o) => !o && setDraft(null)}
        title={draft?.id ? 'Edit business' : 'Add business'}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" busy={save.isPending} onClick={submit}>{draft?.id ? 'Save business' : 'Add business'}</Button>
          </>
        }
      >
        {draft && (
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <Field label="Business name" htmlFor="b-name" error={errors.name}>
              <Input id="b-name" autoFocus value={draft.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name} />
            </Field>
            <Field label="Contact name" htmlFor="b-contact" error={errors.contactName}>
              <Input id="b-contact" value={draft.sameAsName ? draft.name : draft.contactName} disabled={draft.sameAsName} onChange={(e) => set('contactName', e.target.value)} />
            </Field>
            <label className="-mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.sameAsName} onChange={(e) => set('sameAsName', e.target.checked)} className="size-4 accent-[var(--accent)]" />Same as business name</label>
            <Field label="Mobile" htmlFor="b-mobile" error={errors.mobile} hint="10 digits. Each number can belong to one business only.">
              <Input id="b-mobile" inputMode="numeric" maxLength={14} value={draft.mobile} onChange={(e) => set('mobile', e.target.value)} aria-invalid={!!errors.mobile} />
            </Field>
            <Field label="Address" htmlFor="b-addr" error={errors.address}>
              <Input id="b-addr" value={draft.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="City" htmlFor="b-city" error={errors.city}><Input id="b-city" value={draft.city} onChange={(e) => set('city', e.target.value)} /></Field>
              <Field label="Pincode" htmlFor="b-pin" error={errors.pincode}><Input id="b-pin" inputMode="numeric" maxLength={6} value={draft.pincode} onChange={(e) => set('pincode', e.target.value.replace(/\D/g, ''))} aria-invalid={!!errors.pincode} /></Field>
            </div>
            <Field label="Category" htmlFor="b-cat" hint="Optional. For example Retail, Wholesale, Pharmacy."><Input id="b-cat" value={draft.category} onChange={(e) => set('category', e.target.value)} /></Field>
            {draft.id && (
              <label className="flex items-center justify-between gap-3 rounded-md border border-line p-3 text-sm">
                <span><span className="font-medium">Active</span><br /><span className="text-ink-3">Deactivated businesses don't show in the app's search.</span></span>
                <Switch checked={draft.isActive} onChange={(v) => set('isActive', v)} label="Active" />
              </label>
            )}
            <button type="submit" hidden />
          </form>
        )}
      </Drawer>

      <ImportDrawer open={importing} onOpenChange={setImporting} onDone={refresh} />
    </Page>
  );
}

function ImportDrawer({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [rowsPage, setRowsPage] = useState(1);
  const [rowsSize, setRowsSize] = useState(25);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [jobId, setJobId] = useState<string | null>(null);
  const finished = useRef<string | null>(null);

  const job = useQuery({
    queryKey: ['business-import', jobId],
    queryFn: () => api.get<ImportJob>(`/admin/businesses/imports/${jobId}`),
    enabled: !!jobId,
    refetchInterval: (q) => (q.state.data && (q.state.data.status === 'DONE' || q.state.data.status === 'FAILED') ? false : 1000),
  });
  const recent = useQuery({ queryKey: ['business-imports'], queryFn: () => api.get<ImportJob[]>('/admin/businesses/imports'), enabled: open });
  const j = job.data;
  const running = !!j && (j.status === 'QUEUED' || j.status === 'RUNNING');

  useEffect(() => {
    if (!j || finished.current === j.id || running) return;
    finished.current = j.id;
    onDone();
    void recent.refetch();
    if (j.status === 'DONE') toast.success(`${j.created} businesses added from ${j.fileName}`);
    else toast.error(j.error ?? 'The upload failed');
    // react only to the job finishing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [j?.status, j?.id]);

  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append('file', f);
      return api.post<ImportJob>('/admin/businesses/import', fd);
    },
    onSuccess: (r) => {
      toast.success(`${r.fileName} uploaded`, { description: 'Saving the businesses now. Watch the progress here.' });
      finished.current = null;
      setJobId(r.id);
      setFile(null);
      if (input.current) input.current.value = '';
    },
    onError: (e) => setError((e as Error).message),
  });
  const pick = (f: File | null) => {
    setError('');
    if (f && !/\.xlsx$/i.test(f.name)) {
      setError('Choose an .xlsx file. Save the sheet as "Excel Workbook" first.');
      return;
    }
    if (f && f.size > 5 * 1024 * 1024) {
      setError('The file is larger than 5 MB. Split it into smaller files.');
      return;
    }
    setFile(f);
    if (f && !running) upload.mutate(f);
  };
  const pct = j && j.totalRows ? Math.round((j.processedRows / j.totalRows) * 100) : 0;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      title="Upload businesses from Excel"
      width="max-w-xl"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{running ? 'Close (keeps running)' : 'Close'}</Button>
          {file && !upload.isPending && !running && <Button variant="primary" onClick={() => upload.mutate(file)}><Upload className="size-4" />Try again</Button>}
        </>
      }
    >
      <ol className="grid gap-5">
        <li className="grid gap-2">
          <p className="font-medium">1. Download the template</p>
          <p className="text-sm text-ink-2">Fill one business per row. Only <strong>Business Name</strong> is required. Keep the headings in the first row as they are. Up to 10,000 rows per file.</p>
          <div><Button size="sm" onClick={() => void api.download('/admin/businesses/template.xlsx').catch((e: Error) => toast.error(e.message))}><FileSpreadsheet className="size-4" />Download template</Button></div>
        </li>
        <li className="grid gap-2">
          <p className="font-medium">2. Choose the filled-in file</p>
          <label
            className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong p-6 text-center text-sm text-ink-2 hover:border-accent"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0] ?? null); }}
          >
            <FileSpreadsheet className="size-6 text-ink-3" aria-hidden />
            {upload.isPending ? (
              <span className="font-medium text-ink">Uploading {file?.name}…</span>
            ) : running ? (
              <span className="font-medium text-ink">Saving {j?.fileName}… see progress below</span>
            ) : (
              <span>Drop the .xlsx file here, or click to choose. The upload starts by itself.</span>
            )}
            <input ref={input} disabled={upload.isPending || running} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>
          {error && <p className="text-sm text-crit" role="alert">{error}</p>}
          <p className="text-xs text-ink-3">The file is checked and saved in the background in batches. You can close this panel; you'll get a message when it's done.</p>
        </li>
      </ol>

      {j && (
        <section className="mt-6 grid gap-3" aria-label="Upload progress" aria-live="polite">
          <div className="rounded-md border border-line bg-raised p-3">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate font-medium">{j.fileName}</span>
              <span className="shrink-0 text-ink-2">{j.status === 'QUEUED' ? 'Waiting in queue' : j.status === 'RUNNING' ? `${pct}%` : j.status === 'DONE' ? 'Done' : 'Failed'}</span>
            </div>
            {(j.status === 'RUNNING' || j.status === 'QUEUED') && (
              <>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--ink)_8%,transparent)]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${pct}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-ink-3">{j.totalRows ? `${j.processedRows.toLocaleString('en-IN')} of ${j.totalRows.toLocaleString('en-IN')} rows checked · ${j.created} added so far` : 'Reading the file…'}</p>
              </>
            )}
            {j.status === 'DONE' && (
              <p className="mt-1 flex items-center gap-1.5 text-sm"><CheckCircle2 className="size-4 text-moving" aria-hidden /><strong>{j.created}</strong>&nbsp;of {j.totalRows} rows added.{j.skippedCount ? ` ${j.skippedCount} skipped.` : ''}</p>
            )}
            {j.status === 'FAILED' && <p className="mt-1 text-sm text-crit" role="alert">{j.error}</p>}
          </div>
          {j.status === 'DONE' && j.skipped.length > 0 && (
            <div className="panel overflow-hidden">
              <p className="border-b border-line px-4 py-2.5 text-sm font-medium">Skipped rows: fix these in the sheet and upload again</p>
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-surface text-left text-xs text-ink-3"><tr><th className="px-4 py-2 font-medium">Row</th><th className="px-4 py-2 font-medium">Business</th><th className="px-4 py-2 font-medium">Reason</th></tr></thead>
                  <tbody>
                    {j.skipped.slice((rowsPage - 1) * rowsSize, rowsPage * rowsSize).map((r, i) => (
                      <tr key={i} className="border-t border-line"><td className="px-4 py-2 tabular-nums">{r.row || '—'}</td><td className="px-4 py-2">{r.name || '—'}</td><td className="px-4 py-2 text-ink-2">{r.reason}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {j.skipped.length > 25 && <div className="border-t border-line px-4 py-2.5"><Pagination page={rowsPage} pageSize={rowsSize} total={j.skipped.length} onPage={setRowsPage} onPageSize={(n) => { setRowsSize(n); setRowsPage(1); }} unit="rows" /></div>}
            </div>
          )}
        </section>
      )}

      {!!recent.data?.length && (
        <section className="mt-6" aria-label="Recent uploads">
          <p className="mb-2 text-xs font-medium text-ink-3">Recent uploads</p>
          <ul className="panel divide-y divide-line">
            {recent.data.map((r) => (
              <li key={r.id}>
                <button onClick={() => setJobId(r.id)} className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-accent-soft">
                  <span className="min-w-0"><span className="block truncate">{r.fileName}</span><span className="text-xs text-ink-3">{r.createdAt ? ago(r.createdAt) : ''}</span></span>
                  <span className="shrink-0 text-xs text-ink-2">{r.status === 'DONE' ? `${r.created} of ${r.totalRows} added` : r.status === 'FAILED' ? 'Failed' : r.status === 'RUNNING' ? `${r.processedRows} of ${r.totalRows}` : 'Waiting'}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Drawer>
  );
}
