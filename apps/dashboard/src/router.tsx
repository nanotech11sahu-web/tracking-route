import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, redirect } from '@tanstack/react-router';
import { AppShell } from '@/components/layout/AppShell';
import { ErrorState } from '@/components/ui';
import { useAuth } from '@/stores/auth';
import { LoginPage } from '@/pages/Login';
import { SignupPage } from '@/pages/Signup';

const root = createRootRoute({ component: Outlet });

const login = createRoute({
  getParentRoute: () => root,
  path: '/login',
  component: LoginPage,
  beforeLoad: () => {
    if (useAuth.getState().me) throw redirect({ to: '/' });
  },
});

const signup = createRoute({
  getParentRoute: () => root,
  path: '/signup',
  component: SignupPage,
  beforeLoad: () => {
    if (useAuth.getState().me) throw redirect({ to: '/' });
  },
});

const shell = createRoute({
  getParentRoute: () => root,
  id: 'shell',
  component: AppShell,
  beforeLoad: ({ location }) => {
    if (!useAuth.getState().me) throw redirect({ to: '/login', search: { next: location.pathname } });
  },
});

const page = <P extends string>(path: P, load: () => Promise<Record<string, unknown>>, name: string) =>
  createRoute({ getParentRoute: () => shell, path, component: lazyRouteComponent(load as () => Promise<Record<string, React.ComponentType>>, name), errorComponent: ({ error, reset }) => <ErrorState error={error} retry={reset} /> });

const routes = [
  page('/', () => import('@/pages/LiveMap'), 'LiveMapPage'),
  page('/overview', () => import('@/pages/Overview'), 'OverviewPage'),
  page('/employees', () => import('@/pages/Employees'), 'EmployeesPage'),
  page('/employees/$id', () => import('@/pages/EmployeeDetail'), 'EmployeeDetailPage'),
  page('/attendance', () => import('@/pages/Attendance'), 'AttendancePage'),
  page('/visits', () => import('@/pages/Visits'), 'VisitsPage'),
  page('/businesses', () => import('@/pages/Businesses'), 'BusinessesPage'),
  page('/businesses/upload', () => import('@/pages/Businesses'), 'BusinessesUploadPage'),
  page('/clients', () => import('@/pages/Clients'), 'ClientsPage'),
  page('/alerts', () => import('@/pages/Alerts'), 'AlertsPage'),
  page('/reports', () => import('@/pages/Reports'), 'ReportsPage'),
  page('/reports/basic', () => import('@/pages/ReportsBasic'), 'ReportsBasicPage'),
  page('/reports/$report', () => import('@/pages/reports/ReportPage'), 'ReportDetailPage'),
  page('/geofences', () => import('@/pages/Geofences'), 'GeofencesPage'),
  page('/settings', () => import('@/pages/Settings'), 'SettingsPage'),
  page('/users', () => import('@/pages/Users'), 'UsersPage'),
  page('/audit', () => import('@/pages/Audit'), 'AuditPage'),
  page('/app-versions', () => import('@/pages/AppVersions'), 'AppVersionsPage'),
] as const;

const tree = root.addChildren([login, signup, shell.addChildren([...routes])]);

export const router = createRouter({ routeTree: tree, basepath: '/app', defaultPreload: 'intent', scrollRestoration: true });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
