import { useSyncExternalStore } from 'react';

// shortcut: tiny pushState router; the host only needs path matching and deep links. Swap for a real router if routes grow.
const EVENT = 'parkpal:navigate';
const subscribe = (cb: () => void) => {
  addEventListener('popstate', cb);
  addEventListener(EVENT, cb);
  return () => {
    removeEventListener('popstate', cb);
    removeEventListener(EVENT, cb);
  };
};

export function navigate(href: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', href);
  dispatchEvent(new Event(EVENT));
  scrollTo(0, 0);
}

export function useLocation() {
  const href = useSyncExternalStore(subscribe, () => location.pathname + location.search);
  const url = new URL(href, location.origin);
  return { path: url.pathname, query: url.searchParams };
}

/** match('/order/:id', '/order/42') → { id: '42' } */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const s = path.replace(/\/$/, '').split('/');
  if (p.length !== s.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i]!.startsWith(':')) out[p[i]!.slice(1)] = decodeURIComponent(s[i]!);
    else if (p[i] !== s[i]) return null;
  }
  return out;
}
