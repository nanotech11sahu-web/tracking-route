const TZ = 'Asia/Kolkata';
const nfIN = new Intl.NumberFormat('en-IN');

export const num = (n: number) => nfIN.format(Math.round(n));
export const km = (m: number) => (m / 1000).toFixed(1) + ' km';
export const kmNum = (m: number) => (m / 1000).toFixed(1);

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...o });
const fTime = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
const fTimeS = fmt({ hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const fDay = fmt({ day: '2-digit', month: 'short', year: 'numeric' });
const fDayShort = fmt({ day: '2-digit', month: 'short' });
const fWeekday = fmt({ weekday: 'short' });

export const time = (iso: string | null | undefined) => (iso ? fTime.format(new Date(iso)) : '—');
export const timeS = (iso: string | null | undefined) => (iso ? fTimeS.format(new Date(iso)) : '—');
export const day = (iso: string | Date | null | undefined) => (iso ? fDay.format(new Date(iso)) : '—');
export const dayShort = (iso: string | Date) => fDayShort.format(new Date(iso));
export const weekday = (iso: string | Date) => fWeekday.format(new Date(iso));
export const dateTime = (iso: string | null | undefined) => (iso ? `${day(iso)}, ${time(iso)}` : '—');

export function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
}
export function shiftDay(d: string, n: number): string {
  return new Date(new Date(d + 'T12:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
}

export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function duration(s: number): string {
  if (!s || s < 60) return `${Math.max(0, Math.round(s || 0))} s`;
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export const STATUS_LABEL: Record<string, string> = {
  ON_DUTY_MOVING: 'Moving', ON_DUTY_STOPPED: 'Stopped', OFFLINE: 'No signal', GPS_OFF: 'GPS off', OFF_DUTY: 'Off duty',
};

export const humanize = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export function decodePolyline(str: string): Array<[number, number]> {
  let i = 0;
  let lat = 0;
  let lng = 0;
  const out: Array<[number, number]> = [];
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b: number;
      let shift = 0;
      let r = 0;
      do {
        b = str.charCodeAt(i++) - 63;
        r |= (b & 31) << shift;
        shift += 5;
      } while (b >= 32);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (k === 0) lat += d;
      else lng += d;
    }
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}

/** What people see. The company's first and highest role is stored as SUPER_ADMIN and shown as Owner. */
export const roleLabel = (r: string) => (r === 'SUPER_ADMIN' ? 'Owner' : r.charAt(0) + r.slice(1).toLowerCase());
