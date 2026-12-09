import { initials, STATUS_LABEL } from '@/lib/format';
import type { LiveEmployee } from '@/lib/types';

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function pinHtml(e: LiveEmployee, selected: boolean, stale: boolean) {
  const heading = e.status === 'ON_DUTY_MOVING' && e.bearing !== null ? `<span class="heading" style="transform:rotate(${Math.round(e.bearing)}deg)"></span>` : '';
  return `<div class="ft-pin" data-status="${stale ? 'OFFLINE' : e.status}" data-selected="${selected}" role="img" aria-label="${esc(e.name)}, ${STATUS_LABEL[e.status]}">${heading}${esc(initials(e.name))}</div>`;
}

export const dotHtml = (color: string, size = 14) => `<div class="ft-dot" style="background:${color};width:${size}px;height:${size}px"></div>`;
