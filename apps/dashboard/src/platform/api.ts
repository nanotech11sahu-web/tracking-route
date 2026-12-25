import { ApiError } from '@/lib/api';

// The super admin has a token and cookie of their own, separate from any company sign-in.
let token: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onSignedOut: () => void = () => undefined;

export const onPlatformSignOut = (fn: () => void) => (onSignedOut = fn);

const send = (method: string, path: string, body?: object) =>
  fetch('/api/v1/platform' + path, {
    method,
    credentials: 'same-origin',
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

/** Each refresh token works once, so calls made at the same moment share one request. */
export function refresh(): Promise<boolean> {
  return (refreshing ??= send('POST', '/auth/refresh', {})
    .then(async (r) => {
      const j = await r.json().catch(() => null);
      if (!j?.success) return false;
      token = j.data.accessToken;
      return true;
    })
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0)));
}

export async function call<T>(method: string, path: string, body?: object): Promise<T> {
  let res = await send(method, path, body);
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (await refresh()) res = await send(method, path, body);
    if (res.status === 401) {
      token = null;
      onSignedOut();
    }
  }
  const j = await res.json().catch(() => null);
  if (!j) throw new ApiError('BAD_REPLY', 'The server sent an unreadable reply', res.status);
  if (!j.success) throw new ApiError(j.error.code, j.error.message, res.status, j.error.details);
  return j.data as T;
}

export async function login(email: string, password: string) {
  token = (await call<{ accessToken: string }>('POST', '/auth/login', { email, password })).accessToken;
}

export async function logout() {
  await call('POST', '/auth/logout', {}).catch(() => undefined);
  token = null;
  onSignedOut();
}
