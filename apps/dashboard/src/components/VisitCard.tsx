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
  /** The shop's own saved address (Excel upload or typed when the shop was added). */
  shopAddress: string | null;
  /** Area worked out from the check-in GPS point. Often only the town name. */
  address: string | null;
}

const TONE_DOT: Record<string, string> = {
  good: 'var(--moving)',
  accent: 'var(--accent)',
  warn: 'var(--warn)',
  neutral: 'var(--offline)',
};

/**
 * Card that stays open next to a visit pin. Small by default (shop, time, result) so the map stays readable;
 * the selected visit expands to show purpose, follow-up, remarks and addresses.
 */
export function VisitCard({ v, active, onClick }: { v: VisitCardData; active?: boolean; onClick?: () => void }) {
  const tone = v.resultCode ? RESULT_TONE[v.resultCode] ?? 'neutral' : 'accent';
  return (
    <div onClick={onClick} className={`cursor-pointer px-2 py-1 text-left text-[11px] leading-tight ${active ? 'w-52' : 'max-w-44'}`}>
      <p className="truncate text-xs font-semibold text-ink">{v.n ? `${v.n}. ` : ''}{v.business}</p>
      <p className="flex items-center gap-1 whitespace-nowrap text-ink-2">
        <span className="inline-block size-1.5 shrink-0 rounded-full" style={{ background: TONE_DOT[tone] }} aria-hidden />
        {v.result ?? 'At the shop'}
      </p>
      <p className="whitespace-nowrap text-ink-3">{time(v.checkInAt)}{v.durationS !== null ? ` · ${duration(v.durationS)}` : ''}</p>
      {active && (
        <div className="mt-1 space-y-0.5 border-t border-line pt-1 text-ink-2">
          {v.employee && <p className="text-ink-3">{v.employee}</p>}
          <p>{time(v.checkInAt)} – {v.checkOutAt ? time(v.checkOutAt) : 'still there'}</p>
          {v.purpose && <p>Purpose: {v.purpose}</p>}
          {v.followUp && <p>Follow-up: {v.followUp}</p>}
          {v.remarks && <p className="line-clamp-3">“{v.remarks}”</p>}
          {v.shopAddress && <p className="line-clamp-3">Address: {v.shopAddress}</p>}
          {v.address && <p className="line-clamp-2 text-ink-3">GPS area: {v.address}</p>}
        </div>
      )}
    </div>
  );
}
