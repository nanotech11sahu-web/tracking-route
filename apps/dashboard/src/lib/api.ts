export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number, public details?: Array<{ field: string; code: string; message: string }>) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onLogout: () => void = () => undefined;
let onExpired: () => void = () => undefined;

export const tokens = {
  get: () => accessToken,
  set: (t: string | null) => (accessToken = t),
  onLogout: (fn: () => void) => (onLogout = fn),
  /** The company's trial or plan ran out, or it was suspended, while signed in. */
  onExpired: (fn: () => void) => (onExpired = fn),
};

export async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!j?.success) return false;
        accessToken = j.data.accessToken;
        return true;
      })
      .catch(() => false)
      .finally(() => setTimeout(() => (refreshing = null), 0));
  }
  return refreshing;
}

type Body = Record<string, unknown> | unknown[] | FormData | undefined;

async function raw(method: string, path: string, body?: Body, retry = true): Promise<Response> {
  const isForm = body instanceof FormData;
  const res = await fetch('/api/v1' + path, {
    method,
    credentials: 'same-origin',
    headers: { ...(accessToken ? { Authorization: 'Bearer ' + accessToken } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshSession()) return raw(method, path, body, false);
    accessToken = null;
    onLogout();
  }
  return res;
}

export interface WithMeta<T> { data: T; meta?: { nextCursor?: string | null; total?: number } }

export async function request<T>(method: string, path: string, body?: Body): Promise<WithMeta<T>> {
  const res = await raw(method, path, body);
  const j = await res.json().catch(() => null);
  if (!j) throw new ApiError('BAD_REPLY', 'The server sent an unreadable reply', res.status);
  if (j.error?.code === 'SUBSCRIPTION_EXPIRED') onExpired();
  if (!j.success) throw new ApiError(j.error.code, j.error.message, res.status, j.error.details);
  return { data: j.data as T, meta: j.meta };
}

export const api = {
  get: async <T>(p: string) => (await request<T>('GET', p)).data,
  page: <T>(p: string) => request<T[]>('GET', p),
  post: async <T>(p: string, b?: Body) => (await request<T>('POST', p, b)).data,
  patch: async <T>(p: string, b?: Body) => (await request<T>('PATCH', p, b)).data,
  put: async <T>(p: string, b?: Body) => (await request<T>('PUT', p, b)).data,
  del: async <T>(p: string) => (await request<T>('DELETE', p)).data,
  async download(path: string): Promise<{ queued: boolean; exportId?: string }> {
    const res = await raw('GET', path);
    if (res.status === 202) {
      const j = await res.json();
      return { queued: true, exportId: j.data.exportId };
    }
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      if (j?.error?.code === 'SUBSCRIPTION_EXPIRED') onExpired();
      throw new ApiError(j?.error?.code ?? 'ERROR', j?.error?.message ?? 'Download failed', res.status);
    }
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'export';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return { queued: false };
  },
};

export const qs = (o: Record<string, string | number | boolean | undefined | null>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return p.length ? '?' + p.join('&') : '';
};
