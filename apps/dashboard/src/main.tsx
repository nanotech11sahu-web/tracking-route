import logoUrl from './assets/logo.png';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import * as Tooltip from '@radix-ui/react-tooltip';
import { MotionConfig } from 'framer-motion';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import { ApiError } from '@/lib/api';
import { MapsProvider } from '@/maps';
import { useAuth } from '@/stores/auth';
import { useUi } from '@/stores/ui';
import { router } from './router';
import './index.css';

const qc = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15000, refetchOnWindowFocus: true, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
  },
});

function App() {
  const { ready, me, boot } = useAuth();
  const theme = useUi((s) => s.theme);
  useEffect(() => {
    void boot();
  }, []);
  useEffect(() => {
    if (ready) void router.invalidate();
    if (ready && !me) qc.clear();
  }, [ready, me]);
  if (!ready) {
    return (
      <div className="grid h-full place-items-center">
        <div className="flex items-center gap-3 text-ink-2">
          <img src={logoUrl} alt="" width="40" height="40" className="size-10" />
          Opening PMC SMART TRACK
        </div>
      </div>
    );
  }
  return (
    <QueryClientProvider client={qc}>
      <MotionConfig reducedMotion="user">
        <Tooltip.Provider>
          {me ? (
            <MapsProvider>
              <RouterProvider router={router} />
            </MapsProvider>
          ) : (
            <RouterProvider router={router} />
          )}
          <Toaster position="bottom-right" theme={theme} richColors closeButton />
        </Tooltip.Provider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
