import { useQueryClient } from '@tanstack/react-query';
import { Clock, LogOut } from 'lucide-react';
import { useState } from 'react';
import { contactLinks } from '@/landing/contact';
import type { Account } from '@/lib/account';
import logoUrl from '../../assets/logo.png';
import { Button } from '../ui';

export function TrialBanner({ account }: { account: Account }) {
  const days = account.daysLeft ?? 0;
  const trial = account.access === 'TRIAL';
  if (account.state !== 'OK' || !(trial || (account.access === 'PAID' && days <= 7))) return null;
  const ends = account.accessEndsAt ? new Date(account.accessEndsAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '';
  return (
    <p role="status" className="flex shrink-0 flex-wrap items-center gap-x-2 border-b border-line bg-accent-soft px-4 py-2 text-sm">
      <Clock className="size-4 text-accent" aria-hidden />
      <span className="font-medium">{trial ? 'Free trial' : 'Your plan'}: {days} {days === 1 ? 'day' : 'days'} left{ends && `, ends ${ends}`}.</span>
      <span className="text-ink-2">
        To continue, {account.pricePerUser !== null && `₹${account.pricePerUser} per user a month (GST extra): `}
        <a href={contactLinks[0].href} className="font-medium text-accent hover:underline">{contactLinks[0].label}</a>
      </span>
    </p>
  );
}

/** Replaces the whole dashboard once the trial or plan has ended, or the company is suspended. */
export function Blocked({ account, onLogout }: { account: Account; onLogout: () => void }) {
  const qc = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState(false);
  const check = async () => {
    setChecking(true);
    await qc.invalidateQueries();
    setChecking(false);
    setChecked(true);
  };
  const [title, body] =
    account.state === 'SUSPENDED'
      ? ['Your account is suspended', 'Contact PMC SMART TRACK to have it restored.']
      : account.access === 'TRIAL'
        ? ['Your free trial has ended', 'Call or email us to buy a plan. Your dashboard and mobile app open again once we activate it.']
        : ['Your plan has expired', 'Call or email us to renew. Your dashboard and mobile app open again once we activate it.'];
  return (
    <main className="grid min-h-full place-items-center overflow-y-auto px-4 py-10">
      <div className="panel w-full max-w-md space-y-5 p-8">
        <img src={logoUrl} alt="PMC SMART TRACK logo" width="64" height="64" className="size-16" />
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-ink-2">{account.companyName}. {body}</p>
        </div>
        {account.pricePerUser !== null && <p className="text-sm"><span className="text-2xl font-semibold">₹{account.pricePerUser}</span> per user per month, GST extra</p>}
        <ul className="grid gap-2">
          {contactLinks.map((l) => <li key={l.href}><a href={l.href} className="block rounded-md border border-line-strong px-3 py-2 text-sm font-medium break-all hover:border-accent">{l.label}</a></li>)}
        </ul>
        {checked && !checking && <p role="status" className="text-sm text-ink-2">Still not active.</p>}
        <div className="flex justify-between gap-2">
          <Button busy={checking} onClick={() => void check()}>Check again</Button>
          <Button variant="ghost" onClick={onLogout}><LogOut className="size-4" />Log out</Button>
        </div>
      </div>
    </main>
  );
}
