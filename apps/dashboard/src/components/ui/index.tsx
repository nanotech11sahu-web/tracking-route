import * as RDialog from '@radix-ui/react-dialog';
import * as RSwitch from '@radix-ui/react-switch';
import * as RTooltip from '@radix-ui/react-tooltip';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CircleDot, Loader2, MapPinOff, Navigation, PauseCircle, Power, WifiOff, X } from 'lucide-react';
import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { STATUS_LABEL } from '@/lib/format';
import type { LiveStatus } from '@/lib/types';

export const cx = (...c: Array<string | false | null | undefined>) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'quiet' | 'ghost' | 'danger';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-ink hover:brightness-110 border border-transparent',
  quiet: 'bg-raised text-ink border border-line-strong hover:border-ink-3',
  ghost: 'bg-transparent text-ink-2 hover:text-ink hover:bg-accent-soft border border-transparent',
  danger: 'bg-crit text-white hover:brightness-110 border border-transparent',
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean; size?: 'sm' | 'md' }>(
  ({ variant = 'quiet', busy, size = 'md', className, children, disabled, ...p }, ref) => (
    <button
      ref={ref}
      disabled={disabled || busy}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap transition-[filter,border-color,background-color,color] duration-150 ease-out disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer',
        size === 'sm' ? 'h-8 px-3 text-sm' : 'h-10 px-4 text-sm',
        VARIANT[variant],
        className,
      )}
      {...p}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  ),
);

export function Tip({ label, children, side = 'bottom', kbd }: { label: string; children: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; kbd?: string }) {
  return (
    <RTooltip.Root delayDuration={250}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} className="z-[1100] rounded-md bg-ink px-2 py-1 text-xs text-canvas shadow-lg data-[state=delayed-open]:animate-in">
          {label}
          {kbd && <kbd className="ml-2 rounded border border-white/20 px-1 text-[10px]">{kbd}</kbd>}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; kbd?: string; active?: boolean }>(
  ({ label, kbd, active, className, children, ...p }, ref) => (
    <Tip label={label} kbd={kbd}>
      <button
        ref={ref}
        aria-label={label}
        aria-pressed={active}
        className={cx('grid size-9 place-items-center rounded-md text-ink-2 transition-colors duration-150 hover:bg-accent-soft hover:text-ink cursor-pointer', active && 'bg-accent-soft text-accent', className)}
        {...p}
      >
        {children}
      </button>
    </Tip>
  ),
);

const wide = (c?: string) => (/(^|\s)!?(sm:|md:|lg:)?w-/.test(c ?? '') ? '' : 'w-full');
const fieldBase = 'rounded-md border border-line-strong bg-raised px-3 text-sm text-ink placeholder:text-ink-3 transition-colors duration-150 focus:border-accent focus:outline-none aria-[invalid=true]:border-crit';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cx(fieldBase, wide(className), 'h-10', className)} {...p} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => (
  <select ref={ref} className={cx(fieldBase, wide(className), 'h-10 cursor-pointer pr-8', className)} {...p}>
    {children}
  </select>
));
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} className={cx(fieldBase, wide(className), 'min-h-20 py-2', className)} {...p} />);

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? <p className="text-xs text-crit" role="alert">{error}</p> : hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  );
}

export function Switch({ checked, onChange, label, id }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string }) {
  return (
    <RSwitch.Root id={id} checked={checked} onCheckedChange={onChange} aria-label={label} className="relative h-6 w-10 shrink-0 cursor-pointer rounded-full bg-line-strong transition-colors duration-150 data-[state=checked]:bg-accent">
      <RSwitch.Thumb className="block size-5 translate-x-0.5 rounded-full bg-white shadow transition-transform duration-150 ease-out data-[state=checked]:translate-x-[18px]" />
    </RSwitch.Root>
  );
}

export const STATUS_ICON: Record<LiveStatus, typeof Navigation> = { ON_DUTY_MOVING: Navigation, ON_DUTY_STOPPED: PauseCircle, OFFLINE: WifiOff, GPS_OFF: MapPinOff, OFF_DUTY: Power };
export const STATUS_VAR: Record<LiveStatus, string> = { ON_DUTY_MOVING: 'var(--moving)', ON_DUTY_STOPPED: 'var(--stopped)', OFFLINE: 'var(--offline)', GPS_OFF: 'var(--crit)', OFF_DUTY: 'var(--offline)' };

export function StatusPill({ status, compact }: { status: LiveStatus; compact?: boolean }) {
  const Icon = STATUS_ICON[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-2">
      <Icon className="size-3.5" style={{ color: STATUS_VAR[status] }} aria-hidden />
      {!compact && STATUS_LABEL[status]}
    </span>
  );
}

const SEV: Record<string, { c: string; I: typeof AlertTriangle }> = {
  CRITICAL: { c: 'var(--crit)', I: AlertTriangle },
  WARNING: { c: 'var(--warn)', I: AlertTriangle },
  INFO: { c: 'var(--stopped)', I: CircleDot },
};
export function Severity({ level }: { level: string }) {
  const s = SEV[level] ?? SEV.INFO;
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-2">
      <s.I className="size-3.5" style={{ color: s.c }} aria-hidden />
      {level.charAt(0) + level.slice(1).toLowerCase()}
    </span>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'warn' | 'crit' | 'good' }) {
  const t = {
    neutral: 'bg-line text-ink-2',
    accent: 'bg-accent-soft text-accent',
    warn: 'bg-[color-mix(in_srgb,var(--warn)_18%,transparent)] text-ink',
    crit: 'bg-[color-mix(in_srgb,var(--crit)_14%,transparent)] text-crit',
    good: 'bg-[color-mix(in_srgb,var(--moving)_14%,transparent)] text-ink',
  }[tone];
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium', t)}>{children}</span>;
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skeleton', className)} aria-hidden />;

export function Empty({ icon: Icon, title, body, action }: { icon: typeof X; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <Icon className="size-6 text-ink-3" aria-hidden />
      <p className="font-medium text-ink">{title}</p>
      {body && <p className="max-w-sm text-sm text-ink-2">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return <Empty icon={AlertTriangle} title="This view could not load" body={(error as Error)?.message ?? 'Check your connection and try again.'} action={retry && <Button onClick={retry}>Try again</Button>} />;
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Page({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <motion.main initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} className={cx('mx-auto w-full px-4 py-6 sm:px-8', wide ? 'max-w-[1600px]' : 'max-w-6xl')}>
      {children}
    </motion.main>
  );
}

export function Drawer({ open, onOpenChange, title, description, children, footer, width = 'max-w-md' }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; width?: string }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <RDialog.Portal forceMount>
            <RDialog.Overlay asChild forceMount>
              <motion.div className="fixed inset-0 z-[1000] bg-ink/25" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.15, ease: [0.7, 0, 0.84, 0] } }} transition={{ duration: 0.2 }} />
            </RDialog.Overlay>
            <RDialog.Content asChild forceMount>
              <motion.div
                className={cx('fixed inset-y-0 right-0 z-[1001] flex w-full flex-col border-l border-line bg-surface shadow-2xl', width)}
                initial={{ x: 24, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: 24, opacity: 0, transition: { duration: 0.15, ease: [0.7, 0, 0.84, 0] } }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
                  <div>
                    <RDialog.Title className="text-lg font-semibold">{title}</RDialog.Title>
                    {description ? <RDialog.Description className="text-sm text-ink-2">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
                  </div>
                  <RDialog.Close asChild>
                    <IconButton label="Close" kbd="Esc">
                      <X className="size-4" />
                    </IconButton>
                  </RDialog.Close>
                </div>
                <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
                {footer && <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>}
              </motion.div>
            </RDialog.Content>
          </RDialog.Portal>
        )}
      </AnimatePresence>
    </RDialog.Root>
  );
}

export function Confirm({ open, onOpenChange, title, body, confirmLabel, onConfirm, danger, busy }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; body: string; confirmLabel: string; onConfirm: () => void; danger?: boolean; busy?: boolean }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-[1000] bg-ink/30" />
        <RDialog.Content className="panel fixed top-1/2 left-1/2 z-[1001] w-[min(92vw,420px)] -translate-x-1/2 -translate-y-1/2 p-6">
          <RDialog.Title className="text-lg font-semibold">{title}</RDialog.Title>
          <RDialog.Description className="mt-2 text-sm text-ink-2">{body}</RDialog.Description>
          <div className="mt-6 flex justify-end gap-2">
            <RDialog.Close asChild>
              <Button>Cancel</Button>
            </RDialog.Close>
            <Button variant={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string; count?: number }>; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="relative inline-flex rounded-md border border-line bg-surface p-0.5">
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className="relative z-10 cursor-pointer rounded px-3 py-1 text-sm text-ink-2 aria-checked:text-ink">
          {value === o.value && <motion.span layoutId={'seg-' + label} className="absolute inset-0 -z-10 rounded bg-raised shadow-sm" transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }} />}
          {o.label}
          {o.count !== undefined && <span className="ml-1.5 text-ink-3">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, onClick, accent }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void; accent?: string }) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp onClick={onClick} className={cx('panel flex flex-col items-start gap-1 p-4 text-left', onClick && 'cursor-pointer transition-colors duration-150 hover:border-line-strong')}>
      <span className="flex items-center gap-1.5 text-sm text-ink-2">
        {accent && <span className="size-2 rounded-full" style={{ background: accent }} aria-hidden />}
        {label}
      </span>
      <span className="text-2xl font-semibold tracking-tight">{value}</span>
      {sub && <span className="text-xs text-ink-3">{sub}</span>}
    </Comp>
  );
}

