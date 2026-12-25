import { useState, type FormEvent } from 'react';
import { api, ApiError } from '@/lib/api';
import { mobile } from './contact';
import { page } from './site';

const input = 'mt-1 w-full rounded-lg border border-edge bg-white px-3 py-2.5 text-[15px] font-normal';
const action = 'min-h-12 w-full rounded-xl px-4 font-semibold disabled:opacity-60';

export function EnquiryForm() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    // Empty optional fields are left out; the server rejects an empty email.
    data.set('phone', mobile(String(data.get('phone') ?? '')));
    const body: Record<string, unknown> = { consent: data.get('consent') === 'on' };
    for (const k of ['name', 'phone', 'email', 'companyName', 'message']) {
      const v = String(data.get(k) ?? '').trim();
      if (v) body[k] = v;
    }
    setState('sending');
    setError('');
    try {
      await api.post('/public/enquiry', body);
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(err instanceof ApiError ? (err.details?.map((d) => d.message).join('. ') || err.message) : 'Could not reach the server. Check your connection, or call us.');
    }
  }

  const doc = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="font-medium text-teal underline">{text}</a>;

  if (state === 'sent') return <p role="status" className="text-ink-2">Thank you. We have received your enquiry and will contact you.</p>;
  return (
    <form onSubmit={submit} className="grid gap-3 text-sm font-medium md:grid-cols-2">
      <label>Name<input name="name" required minLength={2} maxLength={80} autoComplete="name" className={input} /></label>
      <label>Mobile number<input name="phone" type="tel" required inputMode="tel" maxLength={20} title="10-digit Indian mobile number" autoComplete="tel-national" className={input} /></label>
      <label>Email (optional)<input name="email" type="email" maxLength={190} autoComplete="email" className={input} /></label>
      <label>Company name (optional)<input name="companyName" maxLength={120} autoComplete="organization" className={input} /></label>
      <label className="md:col-span-2">Message (optional)<textarea name="message" maxLength={1000} rows={3} className={input} /></label>
      <label className="flex items-start gap-2 font-normal text-ink-2 md:col-span-2">
        <input name="consent" type="checkbox" required className="mt-0.5 size-4 shrink-0" />
        <span>I Consent to receiving RCS, WhatsApp, Email or SMS from PMC SMART TRACK (Perfect Media Communication) &amp; I have reviewed and agree to {doc(page('terms'), 'Terms & Condition')} and {doc(page('privacy'), 'Privacy Policy')}.</span>
      </label>
      {error && <p role="alert" className="font-normal text-red-700 md:col-span-2">{error}</p>}
      <button type="submit" disabled={state === 'sending'} className={`${action} bg-sun text-deep md:col-span-2`}>{state === 'sending' ? 'Sending' : 'Send enquiry'}</button>
    </form>
  );
}
