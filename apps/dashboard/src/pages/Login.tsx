import logoUrl from '../assets/logo.png';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { motion } from 'framer-motion';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ApiError } from '@/lib/api';
import { Button, Field, Input } from '@/components/ui';
import { useAuth } from '@/stores/auth';
import { FormPage } from '@/landing/site';

const schema = z.object({
  email: z.string().trim().email('Enter the email you use for the dashboard'),
  password: z.string().min(1, 'Enter your password'),
  totp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code').optional().or(z.literal('')),
});
type Form = z.infer<typeof schema>;

export function LoginPage() {
  const login = useAuth((s) => s.login);
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { next?: string };
  const [needTotp, setNeedTotp] = useState(false);
  const [error, setError] = useState('');
  const f = useForm<Form>({ resolver: zodResolver(schema), mode: 'onBlur' });

  const submit = f.handleSubmit(async (v) => {
    setError('');
    try {
      await login(v.email, v.password, v.totp || undefined);
      const next = search.next?.replace(/^\/app/, '') || '/';
      await navigate({ to: next });
    } catch (e) {
      if (e instanceof ApiError && e.details?.some((d) => d.field === 'totp')) setNeedTotp(true);
      setError(e instanceof ApiError ? e.message : 'Could not reach the server. Check your connection and try again.');
    }
  });

  return (
    <FormPage>
      <svg className="pointer-events-none absolute inset-0 h-full w-full text-line-strong" aria-hidden preserveAspectRatio="xMidYMid slice" viewBox="0 0 800 600">
        <motion.path d="M-20 480 C 120 420, 160 300, 300 320 S 520 420, 600 260 S 760 120, 840 160" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="6 10" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1] }} />
        <motion.circle r="7" fill="var(--moving)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.4, duration: 0.3 }} cx="600" cy="260" />
        <circle r="6" fill="var(--accent)" cx="300" cy="320" />
      </svg>
      <motion.form
        onSubmit={submit}
        noValidate
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="panel relative grid w-full max-w-3xl items-center gap-8 p-6 md:grid-cols-2 md:p-8"
      >
        <div>
          <img src={logoUrl} alt="PMC SMART TRACK logo" width="96" height="96" className="mb-4 size-24" />
          <h1 className="text-2xl font-semibold tracking-tight">Sign in to PMC SMART TRACK</h1>
          <p className="mt-1 text-sm text-ink-2">See where your field team is, right now.</p>
        </div>
        <div className="space-y-4">
        <Field label="Email" htmlFor="email" error={f.formState.errors.email?.message}>
          <Input id="email" type="email" autoComplete="username" autoFocus aria-invalid={!!f.formState.errors.email} {...f.register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={f.formState.errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!f.formState.errors.password} {...f.register('password')} />
        </Field>
        {needTotp && (
          <Field label="Authenticator code" htmlFor="totp" error={f.formState.errors.totp?.message}>
            <Input id="totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} {...f.register('totp')} />
          </Field>
        )}
        {error && <p role="alert" className="rounded-md bg-[color-mix(in_srgb,var(--crit)_10%,transparent)] px-3 py-2 text-sm text-crit">{error}</p>}
        <Button type="submit" variant="primary" className="w-full" busy={f.formState.isSubmitting}>
          Sign in
        </Button>
        <p className="text-center text-sm text-ink-2">
          New here? <Link to="/signup" className="font-medium text-accent hover:underline">Start your 3-day free trial</Link>
        </p>
        </div>
      </motion.form>
    </FormPage>
  );
}
