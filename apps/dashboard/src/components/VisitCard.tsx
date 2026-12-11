import { duration, time } from '@/lib/format';
import { RESULT_TONE } from '@/lib/visits';

export interface VisitCardData {
  n?: number;
  business: string;
  employee?: string | null;
  checkInAt: string | null;
  checkOutAt: string | null;
  durationS: number | null;
  purpose: string | null;
  result: string | null;
  resultCode: string | null;
  followUp: string | null;
  remarks: string | null;
  address: string | null;
}

const TONE_BG: Record<string, string> = {
  good: 'color-mix(in srgb, var(--moving) 16%, transparent)',
  accent: 'var(--accent-soft)',
  warn: 'color-mix(in srgb, var(--warn) 22%, transparent)',
  neutral: 'color-mix(in srgb, var(--ink) 8%, transparent)',
};

/** Compact, always-open card shown next to a visit pin on the map. */
export function VisitCard({ v, active, onClick }: { v: VisitCardData; active?: boolean; onClick?: () => void }) {
  const tone = v.resultCode ? RESULT_TONE[v.resultCode] ?? 'neutral' : 'accent';
  return (
    <div onClick={onClick} className={`w-56 cursor-pointer px-3 py-2 text-left text-xs leading-snug ${active ? 'ring-2 ring-accent rounded-[10px]' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">{v.n ? `${v.n}. ` : ''}{v.business}</p>
      </div>
      {v.employee && <p className="text-ink-3">{v.employee}</p>}
      <p className="mt-1 text-ink-2">
        {time(v.checkInAt)} – {v.checkOutAt ? time(v.checkOutAt) : 'still there'}
        {v.durationS !== null ? ` · ${duration(v.durationS)}` : ''}
      </p>
      {v.purpose && <p className="text-ink-2">Purpose: {v.purpose}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <span className="rounded-full px-2 py-0.5 text-[11px] font-medium text-ink" style={{ background: TONE_BG[tone] }}>{v.result ?? 'At the shop'}</span>
        {v.followUp && <span className="text-[11px] text-ink-2">Follow-up {v.followUp}</span>}
      </div>
      {v.remarks && <p className="mt-1 line-clamp-2 text-ink-2">“{v.remarks}”</p>}
      {v.address && <p className="mt-1 line-clamp-1 text-ink-3">{v.address}</p>}
    </div>
  );
}
