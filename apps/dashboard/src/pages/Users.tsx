import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ShieldCheck, UserPlus, Users as UsersIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { ago, humanize, initials } from '@/lib/format';
import type { Role, User } from '@/lib/types';
import { useAuth } from '@/stores/auth';
import { DataTable } from '@/components/DataTable';
import { Badge, Button, Drawer, Empty, Field, Input, Page, PageHeader, Segmented, Select, Switch } from '@/components/ui';

const ROLE_HELP: Record<Role, string> = {
  SUPER_ADMIN: 'Everything, including other admins.',
  ADMIN: 'Everything except managing super admins.',
  MANAGER: 'Sees and acts on their own team only.',
};

interface Form { name: string; email: string; role: Role; password: string; active: boolean }

export function UsersPage() {
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();
  const [role, setRole] = useState<'all' | Role>('all');
  const [edit, setEdit] = useState<User | 'new' | null>(null);
  const q = useQuery({ queryKey: ['users'], queryFn: () => api.page<User>('/admin/users?limit=100') });
  const all = q.data?.data ?? [];
  const data = role === 'all' ? all : all.filter((u) => u.role === role);

  const quick = useMutation({
    mutationFn: ({ id, status }: { id: string; status: User['status'] }) => api.patch(`/admin/users/${id}`, { status }),
    onSuccess: (_, v) => { toast.success(v.status === 'ACTIVE' ? 'User enabled' : 'User disabled and signed out'); void qc.invalidateQueries({ queryKey: ['users'] }); },
    onError: (e) => toast.error((e as Error).message),
  });

  const columns = useMemo<Array<ColumnDef<User, unknown>>>(() => [
    {
      accessorKey: 'name', header: 'Name',
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{initials(row.original.name)}</span>
          <div className="flex flex-col"><span className="font-medium">{row.original.name}{row.original.id === me?.id && <span className="ml-1.5 text-xs text-ink-3">(you)</span>}</span><span className="text-xs text-ink-3">{row.original.email}</span></div>
        </div>
      ),
    },
    { accessorKey: 'role', header: 'Role', cell: ({ getValue }) => <Badge tone={getValue() === 'MANAGER' ? 'neutral' : 'accent'}>{humanize(getValue() as string)}</Badge> },
    { accessorKey: 'mfaEnabled', header: '2-step', cell: ({ getValue }) => (getValue() ? <span className="inline-flex items-center gap-1 text-sm"><ShieldCheck className="size-4 text-moving" />On</span> : <span className="text-ink-3">Off</span>) },
    { accessorKey: 'lastLoginAt', header: 'Last sign-in', cell: ({ getValue }) => (getValue() ? ago(getValue() as string) : 'Never') },
    {
      accessorKey: 'status', header: 'Active',
      cell: ({ row }) => (
        <span onClick={(e) => e.stopPropagation()}>
          <Switch checked={row.original.status === 'ACTIVE'} label={`${row.original.name} active`} onChange={(v) => row.original.id !== me?.id && quick.mutate({ id: row.original.id, status: v ? 'ACTIVE' : 'DISABLED' })} />
        </span>
      ),
    },
  ], [me?.id, quick]);

  return (
    <Page>
      <PageHeader title="Users" description="People who sign in to this dashboard. Field staff are managed under Employees." actions={<Button variant="primary" onClick={() => setEdit('new')}><UserPlus className="size-4" />Add user</Button>} />
      <DataTable data={data} columns={columns} loading={q.isLoading} onRowClick={(u) => setEdit(u)} getRowId={(u) => u.id} rowClass={(u) => (u.status === 'DISABLED' ? 'opacity-60' : undefined)}
        toolbar={<Segmented label="Role" value={role} onChange={setRole} options={[{ value: 'all', label: 'All', count: all.length }, { value: 'SUPER_ADMIN', label: 'Super admins' }, { value: 'ADMIN', label: 'Admins' }, { value: 'MANAGER', label: 'Managers' }]} />}
        empty={<Empty icon={UsersIcon} title="No users with this role" body="Add a user or pick another role." />} footer={<span>{data.length} users</span>} />
      <UserDrawer key={edit === 'new' ? 'new' : edit?.id ?? 'none'} user={edit} onClose={() => setEdit(null)} />
    </Page>
  );
}

function UserDrawer({ user, onClose }: { user: User | 'new' | null; onClose: () => void }) {
  const me = useAuth((s) => s.me);
  const qc = useQueryClient();
  const creating = user === 'new';
  const u = creating ? null : user;
  const [f, setF] = useState<Form>({ name: u?.name ?? '', email: u?.email ?? '', role: u?.role ?? 'MANAGER', password: '', active: u ? u.status === 'ACTIVE' : true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const self = u?.id === me?.id;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: '' })); };

  const save = useMutation({
    mutationFn: () => creating
      ? api.post<User>('/admin/users', { name: f.name.trim(), email: f.email.trim(), role: f.role, password: f.password })
      : api.patch<User>(`/admin/users/${u!.id}`, { name: f.name.trim(), ...(self ? {} : { role: f.role, status: f.active ? 'ACTIVE' : 'DISABLED' }), ...(f.password ? { password: f.password } : {}) }),
    onSuccess: () => { toast.success(creating ? 'User added' : 'User saved'); void qc.invalidateQueries({ queryKey: ['users'] }); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError && e.details?.length) setErrors(Object.fromEntries(e.details.map((d) => [d.field, d.message])));
      else toast.error((e as Error).message);
    },
  });

  const submit = () => {
    const errs: Record<string, string> = {};
    if (f.name.trim().length < 2) errs.name = 'Enter the full name';
    if (creating && !/^\S+@\S+\.\S+$/.test(f.email)) errs.email = 'Enter a valid email';
    if ((creating || f.password) && f.password.length < 8) errs.password = 'Use at least 8 characters with a letter and a number';
    setErrors(errs);
    if (!Object.values(errs).some(Boolean)) save.mutate();
  };

  return (
    <Drawer open={!!user} onOpenChange={(o) => !o && onClose()} title={creating ? 'Add user' : `Edit ${u?.name}`} description={creating ? 'They can sign in right away with this password.' : undefined}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" busy={save.isPending} onClick={submit}>{creating ? 'Add user' : 'Save user'}</Button></>}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <Field label="Full name" htmlFor="u-name" error={errors.name}><Input id="u-name" autoFocus value={f.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name} /></Field>
        <Field label="Email" htmlFor="u-email" error={errors.email} hint={creating ? undefined : 'Email cannot be changed.'}><Input id="u-email" type="email" value={f.email} disabled={!creating} onChange={(e) => set('email', e.target.value)} aria-invalid={!!errors.email} /></Field>
        <Field label="Role" htmlFor="u-role" hint={self ? 'You cannot change your own role.' : ROLE_HELP[f.role]}>
          <Select id="u-role" value={f.role} disabled={self} onChange={(e) => set('role', e.target.value as Role)}>
            {me?.role === 'SUPER_ADMIN' && <option value="SUPER_ADMIN">Super admin</option>}
            <option value="ADMIN">Admin</option><option value="MANAGER">Manager</option>
          </Select>
        </Field>
        <Field label={creating ? 'Password' : 'New password'} htmlFor="u-pw" error={errors.password} hint={creating ? '8 or more characters with a letter and a number.' : 'Leave empty to keep the current one. Changing it signs them out everywhere.'}>
          <Input id="u-pw" type="password" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} aria-invalid={!!errors.password} />
        </Field>
        {!creating && !self && <label className="flex items-center justify-between text-sm">Can sign in <Switch checked={f.active} onChange={(v) => set('active', v)} label="Can sign in" /></label>}
      </form>
    </Drawer>
  );
}
