import { AppWindow, BarChart3, Bell, CalendarDays, FileSpreadsheet, ClipboardList, Hexagon, LayoutDashboard, Map, ScrollText, Settings, Store, UserCog, Users } from 'lucide-react';
import type { Role } from '@/lib/types';

export interface NavItem {
  to: string;
  label: string;
  icon: typeof Map;
  roles?: Role[];
  badge?: 'alerts';
}

const ADMIN: Role[] = ['SUPER_ADMIN', 'ADMIN'];

export const NAV: Array<{ group: string; items: NavItem[] }> = [
  {
    group: 'Monitor',
    items: [
      { to: '/', label: 'Live map', icon: Map },
      { to: '/overview', label: 'Overview', icon: LayoutDashboard },
      { to: '/alerts', label: 'Alerts', icon: Bell, badge: 'alerts' },
    ],
  },
  {
    group: 'Field team',
    items: [
      { to: '/employees', label: 'Employees', icon: Users },
      { to: '/attendance', label: 'Attendance', icon: CalendarDays },
      { to: '/visits', label: 'Visits', icon: ClipboardList },
      { to: '/businesses', label: 'Businesses', icon: Store },
      { to: '/businesses/upload', label: 'Excel upload', icon: FileSpreadsheet, roles: ADMIN },
      { to: '/reports', label: 'Reports', icon: BarChart3 },
    ],
  },
  {
    group: 'Configure',
    items: [
      { to: '/geofences', label: 'Geofences', icon: Hexagon },
      { to: '/settings', label: 'Settings', icon: Settings },
      { to: '/users', label: 'Users', icon: UserCog, roles: ADMIN },
      { to: '/audit', label: 'Audit log', icon: ScrollText, roles: ADMIN },
      { to: '/app-versions', label: 'App versions', icon: AppWindow, roles: ADMIN },
    ],
  },
];
