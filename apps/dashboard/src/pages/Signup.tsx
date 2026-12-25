import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Field, Input } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/stores/auth';
import logoUrl from '../assets/logo.png';
import { mobile } from '@/landing/contact';
import { FormPage, page } from '@/landing/site';

// Mirrors the server: apps/api/src/tenancy/signup.ts and packages/shared/src/validation.ts.
const schema = z
  .object({
    companyName: z.string().trim().min(2, 'Enter your company name').max(120),
    name: z.string().trim().regex(/^[\p{L} .'-]{2,80}$/u, "Use 2 to 80 letters, spaces, . ' or -"),
    email: z.string().trim().email('Enter a valid email').max(190),
    phone: z.string().transform(mobile).pipe(z.string().regex(/^[6-9]\d{9}$/, 'A 10-digit mobile number starting 6 to 9')),
    password: z.string().min(8, 'At least 8 characters').max(64).regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a digit'),
    agree: z.boolean().refine((v) => v, 'Tick the box to continue'),
  })
  .refine((v) => ![v.phone, v.email.split('@')[0].toLowerCase()].includes(v.password.toLowerCase()), { path: ['password'], message: 'Must differ from your phone number and email' });
type Form = z.infer<typeof schema>;

export function SignupPage() {
  const signup = useAuth((s) => s.signup);
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const f = useForm<Form>({ resolver: zodResolver(schema), mode: 'onBlur', defaultValues: { agree: false } });
  const err = f.formState.errors;

  const submit = f.handleSubmit(async ({ agree: _, ...v }) => {
    setError('');
    try {
      await signup(v);
      await navigate({ to: '/' });
    } catch (e) {
      if (e instanceof ApiError) e.details?.forEach((d) => f.setError(d.field as keyof Form, { message: d.message }));
      setError(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    }
  });
  const reg = (k: Exclude<keyof Form, 'agree'>) => ({ id: k, 'aria-invalid': !!err[k], ...f.register(k) });
  const doc = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer" className="font-medium text-accent underline">{text}</a>;

  return (
    <FormPage>
      <form onSubmit={submit} noValidate className="panel grid w-full max-w-4xl gap-x-5 gap-y-4 p-6 md:grid-cols-2 md:p-8">
        <div className="flex items-center gap-4 md:col-span-2">
          <img src={logoUrl} alt="PMC SMART TRACK logo" width="64" height="64" className="size-16 shrink-0" />
          <div>
          <h1 className="text-2xl font-semibold tracking-tight">Start your 3-day free trial</h1>
          <p className="mt-1 text-sm text-ink-2">Create your company's PMC SMART TRACK account.</p>
          </div>
        </div>
        <Field label="Company name" htmlFor="companyName" error={err.companyName?.message}><Input autoComplete="organization" autoFocus {...reg('companyName')} /></Field>
        <Field label="Your name" htmlFor="name" error={err.name?.message}><Input autoComplete="name" {...reg('name')} /></Field>
        <Field label="Email" htmlFor="email" error={err.email?.message}><Input type="email" autoComplete="email" {...reg('email')} /></Field>
        <Field label="Mobile number" htmlFor="phone" error={err.phone?.message}><Input type="tel" inputMode="tel" autoComplete="tel-national" {...reg('phone')} /></Field>
        <Field label="Password" htmlFor="password" error={err.password?.message} hint="8 or more characters with a letter and a digit"><Input type="password" autoComplete="new-password" {...reg('password')} /></Field>
        <div className="self-center">
          <label className="flex items-start gap-2 text-sm text-ink-2">
            <input type="checkbox" required aria-invalid={!!err.agree} className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" {...f.register('agree')} />
            <span>I agree to the {doc(page('terms'), 'Terms & Condition')} and {doc(page('privacy'), 'Privacy Policy')}.</span>
          </label>
          {err.agree && <p role="alert" className="mt-1 text-xs text-crit">{err.agree.message}</p>}
        </div>
        {error && <p role="alert" className="md:col-span-2 rounded-md bg-[color-mix(in_srgb,var(--crit)_10%,transparent)] px-3 py-2 text-sm text-crit">{error}</p>}
        <Button type="submit" variant="primary" className="w-full md:col-span-2" busy={f.formState.isSubmitting}>Start free trial</Button>
        <p className="text-center text-sm text-ink-2 md:col-span-2">Already have an account? <Link to="/login" className="font-medium text-accent hover:underline">Sign in</Link></p>
      </form>
    </FormPage>
  );
}
