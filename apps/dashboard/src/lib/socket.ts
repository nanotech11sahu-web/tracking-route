import { api, refreshSession, tokens } from './api';
import type { LiveEmployee } from './types';
import { useLive } from '@/stores/live';
import { toast } from 'sonner';

type Handler = (payload: Record<string, unknown>) => void;

class LiveSocket {
  private ws: WebSocket | null = null;
  private retry = 0;
  private pollTimer: number | null = null;
  private stopped = true;
  private pending = new Map<string, Partial<LiveEmployee> & { employeeId: string }>();
  private frame = 0;
  private handlers = new Map<string, Set<Handler>>();
  private subs = new Set<string>();

  on(event: string, fn: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)?.add(fn);
    return () => void this.handlers.get(event)?.delete(fn);
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    void this.poll();
    this.connect();
  }

  stop() {
    this.stopped = true;
    this.ws?.close();
    this.ws = null;
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  subscribe(employeeId: string) {
    this.subs.add(employeeId);
    this.send({ action: 'subscribe', employeeId });
    return () => {
      this.subs.delete(employeeId);
      this.send({ action: 'unsubscribe', employeeId });
    };
  }

  private send(o: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  async poll() {
    try {
      useLive.getState().replace(await api.get<LiveEmployee[]>('/admin/live'));
    } catch {
      /* next poll retries */
    }
  }

  private startPolling() {
    if (this.pollTimer) return;
    useLive.getState().setConn('polling');
    this.pollTimer = window.setInterval(() => void this.poll(), 10000);
  }

  private stopPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  private connect() {
    if (this.stopped) return;
    const token = tokens.get();
    if (!token) return;
    useLive.getState().setConn(this.retry ? 'reconnecting' : 'connecting');
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.stopPolling();
      useLive.getState().setConn('live');
      this.subs.forEach((id) => this.send({ action: 'subscribe', employeeId: id }));
      void this.poll();
    };
    ws.onmessage = (m) => {
      try {
        const { event, payload } = JSON.parse(String(m.data)) as { event: string; payload: Record<string, unknown> };
        this.dispatch(event, payload);
      } catch {
        /* ignore */
      }
    };
    ws.onclose = async () => {
      if (this.stopped) return;
      this.retry++;
      if (this.retry >= 2) this.startPolling();
      else useLive.getState().setConn('reconnecting');
      if (this.retry % 3 === 0) await refreshSession();
      setTimeout(() => this.connect(), Math.min(30000, 1000 * 2 ** Math.min(this.retry, 5)));
    };
  }

  private queue(p: Partial<LiveEmployee> & { employeeId: string }) {
    this.pending.set(p.employeeId, { ...(this.pending.get(p.employeeId) ?? {}), ...p });
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const batch = [...this.pending.values()];
      this.pending.clear();
      useLive.getState().patchMany(batch);
    });
  }

  private dispatch(event: string, p: Record<string, unknown>) {
    const live = useLive.getState();
    const id = String(p.employeeId ?? '');
    const name = live.employees[id]?.name ?? 'Employee';
    if (event === 'employee.location') {
      this.queue({
        employeeId: id, lat: p.lat as number, lng: p.lng as number, accuracyM: p.accuracyM as number | null, speedMps: p.speedMps as number | null,
        bearing: p.bearing as number | null, batteryPct: p.batteryPct as number | null, isMock: !!p.isMock, lastPointAt: new Date().toISOString(),
        ...(p.status ? { status: p.status as LiveEmployee['status'] } : {}),
      });
    } else if (event === 'employee.status') {
      const visit = 'currentVisit' in p ? { currentVisit: (p.currentVisit as LiveEmployee['currentVisit']) ?? null } : {};
      this.queue({ employeeId: id, status: p.status as LiveEmployee['status'], since: p.since as string, ...visit });
      if ('currentVisit' in p) {
        const cv = p.currentVisit as LiveEmployee['currentVisit'];
        live.pushFeed({ id: `${id}-v-${cv?.id ?? Date.now()}`, at: new Date().toISOString(), kind: 'status', employeeId: id, text: cv ? `${name} checked in at ${cv.businessName}` : `${name} checked out of the shop` });
        return;
      }
      live.pushFeed({ id: `${id}-${p.since}`, at: new Date().toISOString(), kind: 'status', employeeId: id, text: `${name} is now ${String(p.status).replace('ON_DUTY_', '').replace('_', ' ').toLowerCase()}` });
      if (p.status === 'OFF_DUTY' || (p.status as string).startsWith('ON_DUTY')) void this.poll();
    } else if (event === 'session.updated') {
      if (p.employeeId) this.queue({ employeeId: id, lastPointAt: (p.lastPointAt as string) ?? live.employees[id]?.lastPointAt ?? null });
    } else if (event === 'alert.created') {
      live.bumpAlerts();
      live.pushFeed({ id: 'a' + p.id, at: p.createdAt as string, kind: 'alert', employeeId: id, severity: p.severity as string, text: `${p.employeeName ?? name}: ${p.message}` });
      if (p.severity === 'CRITICAL') toast.error(`${p.employeeName ?? name}`, { description: String(p.message) });
    } else if (event === 'alert.updated') {
      live.bumpAlerts();
    } else if (event === 'visit.updated') {
      live.pushFeed({ id: 'v' + p.id + (p.checkOutAt ? 'o' : 'i'), at: new Date().toISOString(), kind: 'visit', employeeId: id, text: `${p.employeeName ?? name} ${p.checkOutAt ? 'left' : 'checked in at'} ${p.clientName}` });
    }
    this.handlers.get(event)?.forEach((fn) => fn(p));
  }
}

export const liveSocket = new LiveSocket();
