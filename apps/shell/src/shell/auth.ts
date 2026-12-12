import { BFF_URL } from './config';
import { refreshStore } from './tokens';

type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };
type Listener = (signedIn: boolean) => void;

let access: string | null = null;
let refreshing: Promise<boolean> | null = null;
const listeners = new Set<Listener>();
const announce = (v: boolean) => listeners.forEach((l) => l(v));

export const authState = {
  token: () => access,
  subscribe(l: Listener) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  async accept(t: Tokens) {
    access = t.accessToken;
    await refreshStore.set(t.refreshToken);
    announce(true);
  },
  /** Swap the stored refresh token for new tokens. Concurrent callers share one request (refresh tokens are one-use). */
  refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      try {
        const rt = await refreshStore.get();
        if (!rt) return false;
        const res = await fetch(`${BFF_URL}/api/v1/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }) });
        if (!res.ok) {
          if (res.status === 401) await refreshStore.clear();
          return false;
        }
        await authState.accept((await res.json()) as Tokens);
        return true;
      } catch {
        return false;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  },
  async signOut() {
    const rt = await refreshStore.get();
    access = null;
    await refreshStore.clear();
    announce(false);
    if (rt) void fetch(`${BFF_URL}/api/v1/auth/logout`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: rt }) }).catch(() => {});
  },
};

/** fetch that retries once after refreshing an expired access token. */
export const authedFetch: typeof fetch = async (input, init) => {
  const req = new Request(input, init);
  const first = await fetch(req.clone());
  if (first.status !== 401 || req.url.includes('/auth/')) return first;
  if (!(await authState.refresh())) {
    access = null;
    announce(false);
    return first;
  }
  const retry = new Request(req);
  retry.headers.set('authorization', `Bearer ${access}`);
  return fetch(retry);
};
