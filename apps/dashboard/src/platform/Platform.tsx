import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Confirm, Drawer, ErrorState, Field, Input, Segmented } from '@/components/ui';
import { FormPage } from '@/landing/site';
import logoUrl from '../assets/logo.png';
import { call, login, logout, onPlatformSignOut, refresh } from './api';

interface Company {
  id: string; name: string; loginCode: string | null; status: 'ACTIVE' | 'SUSPENDED'; access: 'COMPLIMENTARY' | 'TRIAL' | 'PAID'; state: 'OK' | 'EXPIRED' | 'SUSPENDED';
  accessEndsAt: string | null; seats: number | null; activeEmployees: number; dashboardUsers: number; ownerName: string | null; ownerEmail: string | null; phone: string | null; createdAt: string;
}
interface Enquiry { id: string; name: string; phone: string; email: string | null; companyName: string | null; message: string | null; createdAt: string }
interface Plan { tiers: Array<{ id: string; name: string; pricePerUser: number; minUsers: number; maxUsers: number | null }> }
type Action = { kind: 'activate' | 'extend' | 'suspend' | 'resume'; c: Company };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');
const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2 align-top';

export function Platform() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const qc = useQueryClient();
  useEffect(() => {
    document.title = 'Platform admin | PMC SMART TRACK';
    onPlatformSignOut(() => { qc.clear(); setSignedIn(false); });
    void refresh().then(setSignedIn);
  }, [qc]);
  if (signedIn === null) return <p className="grid h-full place-items-center text-ink-2">Opening</p>;
  return signedIn ? <Panel /> : <SignIn onDone={() => setSignedIn(true)} />;
}

/** A form that reads its named inputs, sends them, and shows what went wrong. */
function Form({ onSubmit, button, children }: { onSubmit: (v: Record<string, string>) => Promise<unknown>; button: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await onSubmit(v);
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      {error && <p role="alert" className="text-sm text-crit">{error}</p>}
      <Button type="submit" variant="primary" busy={busy}>{button}</Button>
    </form>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  return (
    <FormPage>
      <div className="panel grid w-full max-w-3xl items-center gap-8 p-6 md:grid-cols-2 md:p-8">
        <div className="space-y-4">
          <img src={logoUrl} alt="" width="96" height="96" className="size-24" />
          <h1 className="text-2xl font-semibold tracking-tight">Platform admin</h1>
        </div>
        <Form button="Sign in" onSubmit={(v) => login(v.email, v.password).then(onDone)}>
          <Field label="Email" htmlFor="email"><Input id="email" name="email" type="email" required autoComplete="username" autoFocus /></Field>
          <Field label="Password" htmlFor="password"><Input id="password" name="password" type="password" required maxLength={64} autoComplete="current-password" /></Field>
        </Form>
      </div>
    </FormPage>
  );
}

function Panel() {
  const [tab, setTab] = useState<'companies' | 'enquiries' | 'settings'>('companies');
  return (
    <div className="h-full overflow-y-auto">
      <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <img src={logoUrl} alt="" width="32" height="32" className="size-8" />
        <h1 className="font-semibold">Platform admin</h1>
        <Segmented label="Section" value={tab} onChange={setTab} options={[{ value: 'companies', label: 'Companies' }, { value: 'enquiries', label: 'Enquiries' }, { value: 'settings', label: 'Price and password' }]} />
        <Button size="sm" className="ml-auto" onClick={() => void logout()}>Log out</Button>
      </header>
      <main className="mx-auto max-w-[1400px] p-4">{tab === 'companies' ? <Companies /> : tab === 'enquiries' ? <Enquiries /> : <Settings />}</main>
    </div>
  );
}

function Table({ head, empty, children }: { head: string[]; empty: boolean; children: ReactNode }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-xs text-ink-3"><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="px-3 py-8 text-center text-sm text-ink-2">Nothing here yet.</p>}
    </div>
  );
}

function Companies() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['companies'], queryFn: () => call<Company[]>('GET', '/companies') });
  const [action, setAction] = useState<Action | null>(null);
  const act = useMutation({
    mutationFn: ({ a, body }: { a: Action; body?: object }) => call('POST', `/companies/${a.c.id}/${a.kind === 'extend' ? 'extend-trial' : a.kind}`, body ?? {}),
    onSuccess: () => { toast.success('Saved'); setAction(null); void qc.invalidateQueries({ queryKey: ['companies'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <p className="text-ink-2">Loading companies</p>;
  const confirming = action?.kind === 'suspend' || action?.kind === 'resume' ? action : null;
  return (
    <>
      <Table head={['Company', 'Owner', 'Access', 'Ends', 'Employees', 'Dashboard users', 'Joined', 'Actions']} empty={!q.data.length}>
        {q.data.map((c) => (
          <tr key={c.id} className="border-t border-line">
            <td className={td}><p className="font-medium">{c.name}</p><p className="text-xs text-ink-3">{c.loginCode ?? 'No login code'}</p></td>
            <td className={td}><p>{c.ownerName ?? '—'}</p><p className="text-xs text-ink-3">{[c.ownerEmail, c.phone].filter(Boolean).join(' · ')}</p></td>
            <td className={td}>
              <Badge tone={c.state === 'OK' ? 'good' : c.state === 'EXPIRED' ? 'warn' : 'crit'}>{c.state === 'OK' ? 'Active' : c.state === 'EXPIRED' ? 'Expired' : 'Suspended'}</Badge>
              <p className="mt-1 text-xs text-ink-3">{c.access.charAt(0) + c.access.slice(1).toLowerCase()}</p>
            </td>
            <td className={`${td} whitespace-nowrap`}>{day(c.accessEndsAt)}</td>
            <td className={td}>{c.activeEmployees}{c.seats !== null && ` of ${c.seats}`}</td>
            <td className={td}>{c.dashboardUsers}</td>
            <td className={`${td} whitespace-nowrap`}>{day(c.createdAt)}</td>
            <td className={td}>
              <div className="flex gap-2">
                {c.access !== 'COMPLIMENTARY' && <Button size="sm" onClick={() => setAction({ kind: 'activate', c })}>{c.access === 'PAID' ? 'Change plan' : 'Activate'}</Button>}
                {c.access === 'TRIAL' && <Button size="sm" onClick={() => setAction({ kind: 'extend', c })}>Extend trial</Button>}
                <Button size="sm" variant="ghost" onClick={() => setAction({ kind: c.status === 'SUSPENDED' ? 'resume' : 'suspend', c })}>{c.status === 'SUSPENDED' ? 'Resume' : 'Suspend'}</Button>
              </div>
            </td>
          </tr>
        ))}
      </Table>
      <Confirm open={!!confirming} onOpenChange={(o) => !o && setAction(null)} danger={confirming?.kind === 'suspend'} busy={act.isPending}
        title={`${confirming?.kind === 'resume' ? 'Resume' : 'Suspend'} ${confirming?.c.name}?`}
        body={confirming?.kind === 'resume' ? 'The suspension is lifted. The dashboard and app work again if their trial or plan has not ended.' : 'Their dashboard and every employee phone stop working until you resume the company.'}
        confirmLabel={confirming?.kind === 'resume' ? 'Resume company' : 'Suspend company'} onConfirm={() => confirming && act.mutate({ a: confirming })} />
      <Drawer open={action?.kind === 'activate' || action?.kind === 'extend'} onOpenChange={(o) => !o && setAction(null)} title={`${action?.kind === 'extend' ? 'Extend trial for' : 'Activate'} ${action?.c.name ?? ''}`}
        description={action?.kind === 'extend' ? 'Adds days to the trial.' : action?.c.access === 'PAID' && action.c.state === 'OK' ? 'Months are added after the paid time left. Use 0 months to change only the number of users.' : 'Record a payment you have received. The paid plan starts today and any trial days left are dropped.'}>
        {action?.kind === 'activate' && (
          <Form button="Save plan" onSubmit={(v) => act.mutateAsync({ a: action, body: { months: Number(v.months), seats: Number(v.seats) } })}>
            <Field label="Months" htmlFor="months"><Input id="months" name="months" type="number" min={action.c.access === 'PAID' && action.c.state === 'OK' ? 0 : 1} max={36} step={1} defaultValue={1} required /></Field>
            <Field label="Users (active employees allowed)" htmlFor="seats"><Input id="seats" name="seats" type="number" min={Math.max(1, action.c.activeEmployees)} max={100000} step={1} defaultValue={action.c.seats ?? Math.max(1, action.c.activeEmployees)} required /></Field>
          </Form>
        )}
        {action?.kind === 'extend' && (
          <Form button="Extend trial" onSubmit={(v) => act.mutateAsync({ a: action, body: { days: Number(v.days) } })}>
            <Field label="Days" htmlFor="days"><Input id="days" name="days" type="number" min={1} max={90} step={1} defaultValue={3} required /></Field>
          </Form>
        )}
      </Drawer>
    </>
  );
}

function Enquiries() {
  const q = useQuery({ queryKey: ['enquiries'], queryFn: () => call<Enquiry[]>('GET', '/enquiries') });
  if (q.error) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <p className="text-ink-2">Loading enquiries</p>;
  return (
    <Table head={['Received', 'Name', 'Phone', 'Email', 'Company', 'Message']} empty={!q.data.length}>
      {q.data.map((e) => (
        <tr key={e.id} className="border-t border-line">
          <td className={`${td} whitespace-nowrap`}>{new Date(e.createdAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}</td>
          <td className={td}>{e.name}</td>
          <td className={td}><a className="text-accent hover:underline" href={'tel:+91' + e.phone}>{e.phone}</a></td>
          <td className={td}>{e.email ?? '—'}</td>
          <td className={td}>{e.companyName ?? '—'}</td>
          <td className={`${td} max-w-md whitespace-pre-wrap`}>{e.message ?? '—'}</td>
        </tr>
      ))}
    </Table>
  );
}

function Settings() {
  const qc = useQueryClient();
  const plan = useQuery({ queryKey: ['plan'], queryFn: () => call<Plan>('GET', '/plan') });
  return (
    <div className="grid items-start gap-4 md:grid-cols-2">
      <section className="panel space-y-4 p-5">
        <h2 className="text-lg font-semibold">Prices per user per month</h2>
        {plan.error && <ErrorState error={plan.error} retry={() => void plan.refetch()} />}
        {plan.data?.tiers.map((t) => (
          <Form key={t.id} button={`Save ${t.name}`} onSubmit={async (v) => {
            await call('PATCH', '/plan', { id: Number(t.id), pricePerUser: Number(v.price) });
            toast.success('Price saved');
            await qc.invalidateQueries({ queryKey: ['plan'] });
          }}>
            <Field label={`${t.name}, ${t.maxUsers === null ? `${t.minUsers} or more` : `${t.minUsers} to ${t.maxUsers}`} users (₹)`} htmlFor={'price' + t.id}><Input id={'price' + t.id} name="price" type="number" min={1} max={100000} step={1} defaultValue={t.pricePerUser} required /></Field>
          </Form>
        ))}
        <p className="text-xs text-ink-3">Also shown on the website. Search engine descriptions keep the old figures until updated in code.</p>
      </section>
      <section className="panel space-y-4 p-5">
        <h2 className="text-lg font-semibold">Change password</h2>
        <Form button="Change password" onSubmit={async (v) => {
          await call('POST', '/password', { currentPassword: v.current, newPassword: v.next });
          toast.success('Password changed. Sign in again.');
          await logout();
        }}>
          <Field label="Current password" htmlFor="current"><Input id="current" name="current" type="password" required maxLength={64} autoComplete="current-password" /></Field>
          <Field label="New password" htmlFor="next" hint="10 or more characters with a letter and a digit"><Input id="next" name="next" type="password" required minLength={10} maxLength={64} autoComplete="new-password" /></Field>
        </Form>
      </section>
    </div>
  );
}
