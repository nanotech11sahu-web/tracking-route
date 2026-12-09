import { create } from 'zustand';
import type { Alert, LiveEmployee, LiveStatus } from '@/lib/types';

export type Conn = 'connecting' | 'live' | 'reconnecting' | 'polling';

interface LiveState {
  employees: Record<string, LiveEmployee>;
  order: string[];
  conn: Conn;
  selectedId: string | null;
  follow: boolean;
  statusFilter: LiveStatus | 'ALL';
  teamFilter: string;
  search: string;
  feed: Array<{ id: string; at: string; kind: 'alert' | 'status' | 'visit' | 'session'; text: string; employeeId?: string; severity?: string }>;
  alertsVersion: number;
  replace: (list: LiveEmployee[]) => void;
  patchMany: (patches: Array<Partial<LiveEmployee> & { employeeId: string }>) => void;
  setConn: (c: Conn) => void;
  select: (id: string | null) => void;
  setFollow: (f: boolean) => void;
  setStatusFilter: (s: LiveStatus | 'ALL') => void;
  setTeamFilter: (t: string) => void;
  setSearch: (s: string) => void;
  pushFeed: (e: LiveState['feed'][number]) => void;
  bumpAlerts: (a?: Alert) => void;
}

export const useLive = create<LiveState>((set) => ({
  employees: {},
  order: [],
  conn: 'connecting',
  selectedId: null,
  follow: false,
  statusFilter: 'ALL',
  teamFilter: '',
  search: '',
  feed: [],
  alertsVersion: 0,
  replace: (list) => set({ employees: Object.fromEntries(list.map((e) => [e.employeeId, e])), order: list.map((e) => e.employeeId) }),
  patchMany: (patches) =>
    set((s) => {
      const next = { ...s.employees };
      for (const p of patches) if (next[p.employeeId]) next[p.employeeId] = { ...next[p.employeeId], ...p };
      return { employees: next };
    }),
  setConn: (conn) => set({ conn }),
  select: (selectedId) => set({ selectedId }),
  setFollow: (follow) => set({ follow }),
  setStatusFilter: (statusFilter) => set({ statusFilter }),
  setTeamFilter: (teamFilter) => set({ teamFilter }),
  setSearch: (search) => set({ search }),
  pushFeed: (e) => set((s) => ({ feed: [e, ...s.feed].slice(0, 60) })),
  bumpAlerts: () => set((s) => ({ alertsVersion: s.alertsVersion + 1 })),
}));
