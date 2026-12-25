import { zodResolver } from '@hookform/resolvers/zod';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import * as DM from '@radix-ui/react-dropdown-menu';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, FileUp, KeyRound, MoreHorizontal, Pencil, Plus, Smartphone, Unplug, UserMinus, Users } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAccount } from '@/lib/account';
import { api, ApiError, qs } from '@/lib/api';
import { ago, initials } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import type { Employee, User } from '@/lib/types';
import { isAdmin, useAuth } from '@/stores/auth';
import { useLive } from '@/stores/live';
import { DataTable, SearchInput } from '@/components/DataTable';
import { Pagination, usePaging } from '@/components/Pagination';
import { Badge, Button, Confirm, cx, Drawer, Empty, Field, Input, Page, PageHeader, Select, StatusPill } from '@/components/ui';

const PHONE = /^[6-9]\d{9}$/;
const CODE = /^[A-Z0-9-]{3,20}$/;
const NAME = /^[\p{L} .'-]{2,80}$/u;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// The phone's sign-in box takes 20 characters, including the company's "ABCD-" prefix.
const codeLimit = (loginCode?: string | null) => (loginCode ? 20 - loginCode.length - 1 : 20);

const formSchema = (creating: boolean, maxCode: number) =>
  z
    .object({
      employeeCode: z.string().trim().toUpperCase().regex(CODE, '3 to 20 capital letters, digits or -').max(creating ? maxCode : 20, `Use at most ${maxCode} characters`),
      name: z.string().trim().regex(NAME, 'Use 2 to 80 letters, spaces, . \' or -'),
      phone: z.string().trim().regex(PHONE, 'A 10-digit mobile number starting 6 to 9'),
      email: z.string().trim().email('Enter a valid email').or(z.literal('')),
      password: creating ? z.string().min(8, 'At least 8 characters').max(64).regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a digit') : z.string().optional(),
      managerId: z.string(),
      team: z.string().max(60),
      shiftStart: z.string().regex(HHMM, 'Use HH:mm'),
      shiftEnd: z.string().regex(HHMM, 'Use HH:mm'),
    })
    .refine((v) => v.shiftEnd > v.shiftStart, { path: ['shiftEnd'], message: 'Shift must end after it starts' })
    .refine((v) => !v.password || (v.password !== v.employeeCode && v.password !== v.phone), { path: ['password'], message: 'Must differ from the code and phone' });
type FormValues = z.infer<ReturnType<typeof formSchema>>;

export function EmployeesPage() {
  const me = useAuth((s) => s.me);
  const admin = isAdmin(me);
  const live = useLive((s) => s.employees);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [team, setTeam] = useState('');
  const [device, setDevice] = useState('');
  const [editing, setEditing] = useState<Employee | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [action, setAction] = useState<{ kind: 'reset-device' | 'suspend' | 'password'; e: Employee } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const q = useDebounced(search);
  const loginCode = useAccount().data?.loginCode;

  const pg = usePaging([q, status, team, device]);
  const list = useQuery({
    queryKey: ['employees', q, status, team, device, pg.page, pg.size],
    queryFn: () => api.page<Employee>('/admin/employees' + qs({ search: q, status, team, deviceBound: device, limit: pg.size, page: pg.page })),
    placeholderData: keepPreviousData,
  });
  const teams = [...new Set(Object.values(live).map((e) => e.team).filter(Boolean))] as string[];

  const bulk = useMutation({
    mutationFn: async (st: 'SUSPENDED' | 'ACTIVE') => {
      for (const id of selected) await api.patch(`/admin/employees/${id}`, { status: st });
    },
    onSuccess: (_, st) => { toast.success(`${selected.size} employees ${st === 'ACTIVE' ? 'reactivated' : 'suspended'}`); setSelected(new Set()); void qc.invalidateQueries({ queryKey: ['employees'] }); },
    onError: (e) => toast.error((e as Error).message),
  });

  const columns: Array<ColumnDef<Employee, unknown>> = [
    ...(admin
      ? [{
          id: 'sel',
          header: () => <input type="checkbox" aria-label="Select all" checked={!!list.data?.data.length && selected.size === list.data.data.length} onChange={(e) => setSelected(e.target.checked ? new Set(list.data?.data.map((r) => r.id)) : new Set())} onClick={(e) => e.stopPropagation()} className="size-4 accent-[var(--accent)]" />,
          cell: ({ row }: { row: { original: Employee } }) => <input type="checkbox" aria-label={`Select ${row.original.name}`} checked={selected.has(row.original.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => { const n = new Set(selected); if (e.target.checked) n.add(row.original.id); else n.delete(row.original.id); setSelected(n); }} className="size-4 accent-[var(--accent)]" />,
        } as ColumnDef<Employee, unknown>]
      : []),
    {
      accessorKey: 'name',
      header: 'Employee',
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full bg-surface text-xs font-semibold">{initials(row.original.name)}</span>
          <div>
            <p className="font-medium">{row.original.name}</p>
            <p className="text-xs text-ink-3">{row.original.employeeCode}</p>
          </div>
        </div>
      ),
    },
    { id: 'live', header: 'Right now', cell: ({ row }) => (live[row.original.id] ? <StatusPill status={live[row.original.id].status} /> : <span className="text-ink-3">—</span>) },
    { accessorKey: 'team', header: 'Team', cell: ({ getValue }) => (getValue() as string) ?? <span className="text-ink-3">—</span> },
    { accessorKey: 'managerName', header: 'Manager', cell: ({ getValue }) => (getValue() as string) ?? <span className="text-ink-3">—</span> },
    { id: 'shift', header: 'Shift', cell: ({ row }) => (row.original.shiftStart ? `${row.original.shiftStart}–${row.original.shiftEnd}` : <span className="text-ink-3">Company default</span>) },
    { id: 'device', header: 'Phone', cell: ({ row }) => (row.original.device ? <span className="flex items-center gap-1.5"><Smartphone className="size-3.5 text-ink-3" aria-hidden />{row.original.device.model ?? 'Linked'}<span className="text-xs text-ink-3">{ago(row.original.device.lastSeenAt)}</span></span> : <Badge>Not linked</Badge>) },
    { accessorKey: 'status', header: 'Status', cell: ({ getValue }) => <Badge tone={getValue() === 'ACTIVE' ? 'good' : getValue() === 'SUSPENDED' ? 'warn' : 'neutral'}>{String(getValue()).charAt(0) + String(getValue()).slice(1).toLowerCase()}</Badge> },
    ...(admin
      ? [{
          id: 'actions',
          header: () => <span className="sr-only">Actions</span>,
          cell: ({ row }: { row: { original: Employee } }) => (
            <DM.Root>
              <DM.Trigger asChild>
                <button onClick={(e) => e.stopPropagation()} aria-label={`Actions for ${row.original.name}`} className="grid size-8 cursor-pointer place-items-center rounded-md text-ink-2 hover:bg-accent-soft"><MoreHorizontal className="size-4" /></button>
              </DM.Trigger>
              <DM.Portal>
                <DM.Content align="end" className="panel z-[1100] min-w-48 p-1" onClick={(e) => e.stopPropagation()}>
                  {[
                    { l: 'Edit details', i: Pencil, f: () => setEditing(row.original) },
                    { l: 'Reset password', i: KeyRound, f: () => setAction({ kind: 'password', e: row.original }) },
                    ...(row.original.device ? [{ l: 'Unlink phone', i: Unplug, f: () => setAction({ kind: 'reset-device', e: row.original }) }] : []),
                    { l: row.original.status === 'ACTIVE' ? 'Suspend' : 'Reactivate', i: UserMinus, f: () => setAction({ kind: 'suspend', e: row.original }) },
                  ].map((a) => (
                    <DM.Item key={a.l} onSelect={a.f} className="flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm outline-none data-[highlighted]:bg-accent-soft"><a.i className="size-4 text-ink-3" />{a.l}</DM.Item>
                  ))}
                </DM.Content>
              </DM.Portal>
            </DM.Root>
          ),
        } as ColumnDef<Employee, unknown>]
      : []),
  ];

  return (
    <Page wide>
      <PageHeader
        title="Employees"
        description="Field staff who use the mobile app. Each person can be linked to one phone."
        actions={admin && <>
          <Button onClick={() => setImporting(true)}><FileUp className="size-4" /> Import CSV</Button>
          <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" /> Add employee</Button>
        </>}
      />
      {admin && loginCode && (
        <p className="panel mb-4 px-4 py-3 text-sm text-ink-2">
          Company login code <strong className="font-semibold tracking-wide text-ink">{loginCode}</strong>. Employees sign in on the phone app with {loginCode}-EMPLOYEECODE, for example {loginCode}-E001.
        </p>
      )}
      <DataTable
        data={list.data?.data ?? []}
        columns={columns}
        loading={list.isLoading}
        getRowId={(r) => r.id}
        onRowClick={(r) => void navigate({ to: '/employees/$id', params: { id: r.id } })}
        empty={<Empty icon={Users} title={q ? 'No one matches that search' : 'No employees yet'} body={q ? 'Try a name, code or phone number.' : 'Add your field staff so they can log in to the app.'} action={admin && !q && <Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-4" />Add employee</Button>} />}
        toolbar={
          <>
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, code or phone" />
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status" className="h-9 w-auto"><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="EXITED">Exited</option><option value="">Any status</option></Select>
            <Select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Team" className="h-9 w-auto"><option value="">All teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</Select>
            <Select value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Phone" className="h-9 w-auto"><option value="">Any phone state</option><option value="true">Phone linked</option><option value="false">No phone linked</option></Select>
            <AnimatePresence>
              {selected.size > 0 && (
                <motion.div initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="ml-auto flex items-center gap-2">
                  <span className="text-sm text-ink-2">{selected.size} selected</span>
                  <Button size="sm" onClick={() => bulk.mutate('SUSPENDED')} busy={bulk.isPending}>Suspend</Button>
                  <Button size="sm" onClick={() => bulk.mutate('ACTIVE')} busy={bulk.isPending}>Reactivate</Button>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        }
        unit="employees"
        paging={{ page: pg.page, pageSize: pg.size, total: list.data?.meta?.total ?? 0, onPage: pg.setPage, onPageSize: pg.setSize }}
      />
      <EmployeeDrawer value={editing} onClose={() => setEditing(null)} />
      <ImportWizard open={importing} onClose={() => setImporting(false)} />
      <RowAction action={action} onClose={() => setAction(null)} />
    </Page>
  );
}

function EmployeeDrawer({ value, onClose }: { value: Employee | 'new' | null; onClose: () => void }) {
  const creating = value === 'new';
  const e = value && value !== 'new' ? value : null;
  const qc = useQueryClient();
  const loginCode = useAccount().data?.loginCode;
  const maxCode = codeLimit(loginCode);
  const managers = useQuery({ queryKey: ['managers'], queryFn: () => api.page<User>('/admin/users?limit=100').then((r) => r.data).catch(() => [] as User[]), enabled: !!value });
  const f = useForm<FormValues>({
    resolver: zodResolver(formSchema(creating, maxCode)),
    mode: 'onBlur',
    values: { employeeCode: e?.employeeCode ?? '', name: e?.name ?? '', phone: e?.phone ?? '', email: e?.email ?? '', password: '', managerId: e?.managerId ?? '', team: e?.team ?? '', shiftStart: e?.shiftStart ?? '09:30', shiftEnd: e?.shiftEnd ?? '18:30' },
  });
  const save = useMutation({
    mutationFn: (v: FormValues) => {
      const body = { name: v.name, phone: v.phone, email: v.email || undefined, managerId: v.managerId || undefined, team: v.team || undefined, shiftStart: v.shiftStart, shiftEnd: v.shiftEnd };
      return creating ? api.post<Employee>('/admin/employees', { ...body, employeeCode: v.employeeCode, password: v.password }) : api.patch<Employee>(`/admin/employees/${e?.id}`, { ...body, email: v.email || null, managerId: v.managerId || null, team: v.team || null });
    },
    onSuccess: (r) => { toast.success(creating ? `${r.name} added` : 'Changes saved', { description: creating ? `They can now log in to the app with ${loginCode ? `${loginCode}-${r.employeeCode}` : 'their code'} and their password.` : undefined }); void qc.invalidateQueries({ queryKey: ['employees'] }); onClose(); },
    onError: (err) => {
      if (err instanceof ApiError && err.details) err.details.forEach((d) => f.setError(d.field as keyof FormValues, { message: d.message }));
      else toast.error((err as Error).message);
    },
  });
  const err = f.formState.errors;
  const reg = (k: keyof FormValues) => ({ id: k, 'aria-invalid': !!err[k], ...f.register(k) });
  return (
    <Drawer open={!!value} onOpenChange={(o) => !o && onClose()} title={creating ? 'Add employee' : `Edit ${e?.name}`} description={creating ? loginCode ? `They log in to the app with ${loginCode}-EMPLOYEECODE and this password.` : 'They log in to the app with the employee code and this password.' : undefined}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={save.isPending} onClick={f.handleSubmit((v) => save.mutate(v))}>{creating ? 'Add employee' : 'Save changes'}</Button></>}>
      <form className="space-y-4" onSubmit={f.handleSubmit((v) => save.mutate(v))} noValidate>
        <Field label="Employee code" htmlFor="employeeCode" error={err.employeeCode?.message} hint={loginCode ? `Up to ${maxCode} characters, for example E001. They sign in with ${loginCode}- followed by this code.` : 'Printed on their ID card, for example MKT-014'}>
          <Input {...reg('employeeCode')} maxLength={creating ? maxCode : 20} disabled={!creating} className="uppercase" />
        </Field>
        <Field label="Full name" htmlFor="name" error={err.name?.message}><Input {...reg('name')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Mobile number" htmlFor="phone" error={err.phone?.message}><Input inputMode="numeric" maxLength={10} {...reg('phone')} /></Field>
          <Field label="Email (optional)" htmlFor="email" error={err.email?.message}><Input type="email" {...reg('email')} /></Field>
        </div>
        {creating && <Field label="App password" htmlFor="password" error={err.password?.message} hint="8 or more characters with a letter and a digit"><Input type="text" autoComplete="new-password" {...reg('password')} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Manager" htmlFor="managerId"><Select {...reg('managerId')}><option value="">No manager</option>{managers.data?.filter((u) => u.status === 'ACTIVE').map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
          <Field label="Team" htmlFor="team" error={err.team?.message}><Input placeholder="North" {...reg('team')} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Shift starts" htmlFor="shiftStart" error={err.shiftStart?.message}><Input type="time" {...reg('shiftStart')} /></Field>
          <Field label="Shift ends" htmlFor="shiftEnd" error={err.shiftEnd?.message}><Input type="time" {...reg('shiftEnd')} /></Field>
        </div>
      </form>
    </Drawer>
  );
}

function RowAction({ action, onClose }: { action: { kind: 'reset-device' | 'suspend' | 'password'; e: Employee } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [pw, setPw] = useState('');
  const m = useMutation({
    mutationFn: () => {
      if (!action) return Promise.resolve();
      if (action.kind === 'reset-device') return api.post(`/admin/employees/${action.e.id}/reset-device`);
      if (action.kind === 'password') return api.post(`/admin/employees/${action.e.id}/reset-password`, { password: pw });
      return api.patch(`/admin/employees/${action.e.id}`, { status: action.e.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' });
    },
    onSuccess: () => {
      toast.success(action?.kind === 'password' ? 'Password changed. Share it with them in person.' : action?.kind === 'reset-device' ? 'Phone unlinked' : 'Status updated');
      void qc.invalidateQueries({ queryKey: ['employees'] });
      setPw('');
      onClose();
    },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!action) return null;
  if (action.kind === 'password') {
    return (
      <Drawer open onOpenChange={(o) => !o && onClose()} title={`Reset ${action.e.name}'s password`} description="They are logged out of the app and must use the new password." footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={m.isPending} disabled={pw.length < 8} onClick={() => m.mutate()}>Set new password</Button></>}>
        <Field label="New password" htmlFor="newpw" hint="8 or more characters with a letter and a digit"><Input id="newpw" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
      </Drawer>
    );
  }
  const suspend = action.kind === 'suspend';
  const active = action.e.status === 'ACTIVE';
  return (
    <Confirm open onOpenChange={(o) => !o && onClose()} danger={suspend ? active : true} busy={m.isPending} onConfirm={() => m.mutate()}
      title={suspend ? `${active ? 'Suspend' : 'Reactivate'} ${action.e.name}?` : `Unlink ${action.e.name}'s phone?`}
      body={suspend ? (active ? 'They are logged out and cannot punch in until reactivated.' : 'They can log in and punch in again.') : 'They are logged out on the current phone and can sign in on a new one.'}
      confirmLabel={suspend ? (active ? 'Suspend' : 'Reactivate') : 'Unlink phone'} />
  );
}

interface ImportReport { dryRun: boolean; total: number; valid: number; created: number; rows: Array<{ row: number; employeeCode: string; ok: boolean; errors: Array<{ field: string; message: string }> }> }
const TARGETS = ['employeeCode', 'name', 'phone', 'password', 'email', 'team', 'managerEmail', 'shiftStart', 'shiftEnd'] as const;

function ImportWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const loginCode = useAccount().data?.loginCode;
  const [rowsPage, setRowsPage] = useState(1);
  const [rowsSize, setRowsSize] = useState(25);
  const qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [header, setHeader] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [report, setReport] = useState<ImportReport | null>(null);
  const reset = () => { setStep(0); setHeader([]); setRows([]); setMapping({}); setReport(null); onClose(); };
  const parse = async (file: File) => {
    const text = (await file.text()).replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const split = (l: string) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim()) ?? [];
    const h = split(lines[0]).filter((x, i, a) => x || i < a.length - 1);
    setHeader(h);
    setRows(lines.slice(1).map(split));
    setMapping(Object.fromEntries(TARGETS.map((t) => [t, h.find((x) => x.toLowerCase().replace(/[^a-z]/g, '') === t.toLowerCase()) ?? ''])));
    setStep(1);
  };
  const buildCsv = () => {
    const cols = TARGETS.filter((t) => mapping[t]);
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[header.indexOf(mapping[c])] ?? '')).join(','))].join('\n');
  };
  const send = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const fd = new FormData();
      fd.append('file', new Blob([buildCsv()], { type: 'text/csv' }), 'employees.csv');
      return api.post<ImportReport>('/admin/employees/import' + (dryRun ? '?dryRun=true' : ''), fd);
    },
    onSuccess: (r) => {
      setReport(r);
      setStep(r.dryRun ? 2 : 3);
      if (!r.dryRun) { void qc.invalidateQueries({ queryKey: ['employees'] }); toast.success(`${r.created} employees imported`); }
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const required = ['employeeCode', 'name', 'phone', 'password'];
  const steps = ['Upload', 'Match columns', 'Check rows', 'Done'];
  return (
    <Drawer open={open} onOpenChange={(o) => !o && reset()} title="Import employees from CSV" width="max-w-2xl"
      footer={
        step === 1 ? <><Button onClick={() => setStep(0)}>Back</Button><Button variant="primary" disabled={required.some((r) => !mapping[r])} busy={send.isPending} onClick={() => send.mutate(true)}>Check {rows.length} rows</Button></>
        : step === 2 ? <><Button onClick={() => setStep(1)}>Back</Button><Button variant="primary" disabled={!report?.valid} busy={send.isPending} onClick={() => send.mutate(false)}>Import {report?.valid} valid rows</Button></>
        : step === 3 ? <Button variant="primary" onClick={reset}>Close</Button> : undefined
      }>
      <ol className="mb-6 flex items-center gap-2" aria-label="Import steps">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={cx('grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold transition-colors duration-200', i < step ? 'bg-accent text-accent-ink' : i === step ? 'border-2 border-accent text-accent' : 'border border-line-strong text-ink-3')} aria-current={i === step ? 'step' : undefined}>{i < step ? <Check className="size-3.5" /> : i + 1}</span>
            <span className={cx('hidden text-sm sm:inline', i === step ? 'font-medium' : 'text-ink-3')}>{s}</span>
            {i < steps.length - 1 && <span className="h-px flex-1 bg-line-strong" />}
          </li>
        ))}
      </ol>
      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.15 }}>
          {step === 0 && (
            <label className="flex cursor-pointer flex-col items-center gap-3 rounded-lg border-2 border-dashed border-line-strong px-6 py-14 text-center hover:border-accent">
              <FileUp className="size-8 text-ink-3" aria-hidden />
              <span className="font-medium">Choose a CSV file</span>
              <span className="max-w-sm text-sm text-ink-2">Needs columns for employee code, name, phone and password. Email, team, manager email and shift times are optional.{loginCode && ` Codes can be up to ${codeLimit(loginCode)} characters, without the ${loginCode}- prefix.`}</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => e.target.files?.[0] && void parse(e.target.files[0])} />
            </label>
          )}
          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">Match each field to a column in your file. {rows.length} data rows found.</p>
              {TARGETS.map((t) => (
                <div key={t} className="grid grid-cols-[1fr_1.4fr] items-center gap-3">
                  <label htmlFor={'map-' + t} className="text-sm">{t.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}{required.includes(t) && <span className="text-crit"> *</span>}</label>
                  <Select id={'map-' + t} value={mapping[t] ?? ''} onChange={(e) => setMapping({ ...mapping, [t]: e.target.value })} className="h-9">
                    <option value="">Not in file</option>
                    {header.map((h) => <option key={h}>{h}</option>)}
                  </Select>
                </div>
              ))}
            </div>
          )}
          {(step === 2 || step === 3) && report && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="panel p-3"><p className="text-xs text-ink-3">Rows</p><p className="text-xl font-semibold">{report.total}</p></div>
                <div className="panel p-3"><p className="text-xs text-ink-3">{step === 3 ? 'Imported' : 'Ready'}</p><p className="text-xl font-semibold text-moving">{step === 3 ? report.created : report.valid}</p></div>
                <div className="panel p-3"><p className="text-xs text-ink-3">Need fixing</p><p className="text-xl font-semibold text-crit">{report.total - report.valid}</p></div>
              </div>
              <div className="max-h-80 overflow-auto rounded-md border border-line">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-surface text-left text-xs text-ink-3"><tr><th className="px-3 py-2 font-medium">Row</th><th className="px-3 py-2 font-medium">Code</th><th className="px-3 py-2 font-medium">Result</th></tr></thead>
                  <tbody>
                    {report.rows.slice((rowsPage - 1) * rowsSize, rowsPage * rowsSize).map((r) => (
                      <tr key={r.row} className="border-t border-line">
                        <td className="px-3 py-2 text-ink-3">{r.row}</td>
                        <td className="px-3 py-2 font-medium">{r.employeeCode || '—'}</td>
                        <td className="px-3 py-2">{r.ok ? <Badge tone="good">{step === 3 ? 'Imported' : 'Ready'}</Badge> : <span className="text-crit">{r.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {report.rows.length > 25 && <div className="border-t border-line px-4 py-2.5"><Pagination page={rowsPage} pageSize={rowsSize} total={report.rows.length} onPage={setRowsPage} onPageSize={(n) => { setRowsSize(n); setRowsPage(1); }} unit="rows" /></div>}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </Drawer>
  );
}
