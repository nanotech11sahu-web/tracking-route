const FT = {
  base: '/api/v1',
  store(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) {} },
  read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  get token() { return FT.read(FT.kind + '_access'); },
  set token(v) { FT.store(FT.kind + '_access', v); },
  get refresh() { return FT.read(FT.kind + '_refresh'); },
  set refresh(v) { FT.store(FT.kind + '_refresh', v); },
  kind: 'ft',
  get deviceId() {
    try { let d = localStorage.getItem('ft_device'); if (!d) { d = 'web-' + crypto.randomUUID(); localStorage.setItem('ft_device', d); } return d; }
    catch (e) { return 'web-session-' + (window.__d = window.__d || Math.random().toString(36).slice(2, 12)); }
  },
  headers(extra) {
    const h = { 'X-Request-Time': String(Date.now()), ...(extra || {}) };
    if (FT.token) h.Authorization = 'Bearer ' + FT.token;
    if (FT.kind === 'emp') { h['X-Device-Id'] = FT.deviceId; h['X-App-Version'] = 'web'; }
    return h;
  },
  refreshing: null,
  async tryRefresh() {
    if (!FT.refreshing) {
      FT.refreshing = (async () => {
        const body = FT.kind === 'emp' ? { refreshToken: FT.refresh, deviceId: FT.deviceId } : {};
        if (FT.kind === 'emp' && !FT.refresh) return false;
        const res = await fetch(FT.base + '/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const j = await res.json().catch(() => ({}));
        if (!j.success) { FT.token = null; FT.refresh = null; return false; }
        FT.token = j.data.accessToken; if (j.data.refreshToken) FT.refresh = j.data.refreshToken; return true;
      })().finally(() => setTimeout(() => (FT.refreshing = null), 0));
    }
    return FT.refreshing;
  },
  async api(method, path, body, retried) {
    const isForm = body instanceof FormData;
    const res = await fetch(FT.base + path, {
      method, credentials: 'same-origin',
      headers: FT.headers(isForm || !body ? {} : { 'Content-Type': 'application/json' }),
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    let j; try { j = await res.json(); } catch (e) { throw Object.assign(new Error('Server returned an unreadable reply'), { code: 'BAD_REPLY' }); }
    if (!j.success) {
      const err = Object.assign(new Error(j.error?.message || 'Request failed'), { code: j.error?.code, details: j.error?.details });
      if (err.code === 'UNAUTHENTICATED' && !retried && !path.startsWith('/auth/') && (await FT.tryRefresh().catch(() => false))) return FT.api(method, path, body, true);
      if (err.code === 'UNAUTHENTICATED') FT.token = null;
      throw err;
    }
    return j.data;
  },
  km(m) { return ((m || 0) / 1000).toFixed(m < 10000 ? 2 : 1) + ' km'; },
  ago(iso) { if (!iso) return 'never'; const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000)); return s < 60 ? s + ' s ago' : s < 3600 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago'; },
  esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); },
  load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
};
