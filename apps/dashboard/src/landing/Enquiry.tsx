import { useState, type FormEvent, type RefObject } from 'react';
import { api, ApiError } from '@/lib/api';
import { contactLinks, mobile } from './contact';

const input = 'mt-1 w-full rounded-lg border border-edge bg-white px-3 py-2.5 text-[15px] font-normal';
const action = 'min-h-12 w-full rounded-xl px-4 font-semibold disabled:opacity-60';

export function Enquiry({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const close = () => dialog.current?.close();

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

  return (
    <dialog ref={dialog} aria-labelledby="contact-title" onClose={() => state === 'sent' && setState('idle')} onClick={(e) => e.target === e.currentTarget && close()} className="m-auto w-[min(92vw,30rem)] rounded-2xl p-0 text-ink backdrop:bg-black/60">
      <div className="p-6">
        <h2 id="contact-title" className="text-xl font-bold">Contact us</h2>
        {state === 'sent' ? (
          <p role="status" className="mt-3 text-ink-2">Thank you. We have received your enquiry and will contact you.</p>
        ) : (
          <form onSubmit={submit} className="mt-3 grid gap-3 text-sm font-medium">
            <label>Name<input name="name" required minLength={2} maxLength={80} autoComplete="name" className={input} /></label>
            <label>Mobile number<input name="phone" type="tel" required inputMode="tel" maxLength={20} title="10-digit Indian mobile number" autoComplete="tel-national" className={input} /></label>
            <label>Email (optional)<input name="email" type="email" maxLength={190} autoComplete="email" className={input} /></label>
            <label>Company name (optional)<input name="companyName" maxLength={120} autoComplete="organization" className={input} /></label>
            <label>Message (optional)<textarea name="message" maxLength={1000} rows={3} className={input} /></label>
            <label className="flex items-start gap-2 font-normal text-ink-2">
              <input name="consent" type="checkbox" required className="mt-0.5 size-4 shrink-0" />
              <span>I Consent to receiving RCS, WhatsApp, Email or SMS from PMC SMART TRACK (Perfect Media Communication) &amp; I have reviewed and agree to {doc('/terms', 'Terms & Condition')} and {doc('/privacy', 'Privacy Policy')}.</span>
            </label>
            {error && <p role="alert" className="font-normal text-red-700">{error}</p>}
            <button type="submit" disabled={state === 'sending'} className={`${action} bg-sun text-deep`}>{state === 'sending' ? 'Sending' : 'Send enquiry'}</button>
          </form>
        )}
        <ul className="mt-4 grid gap-1 border-t border-edge pt-3 text-sm">
          {contactLinks.map((l) => <li key={l.href}><a href={l.href} className="flex min-h-10 items-center font-medium break-all text-teal hover:underline">{l.label}</a></li>)}
        </ul>
        <button type="button" onClick={close} className={`${action} mt-3 bg-deep text-white`}>Close</button>
      </div>
    </dialog>
  );
}
