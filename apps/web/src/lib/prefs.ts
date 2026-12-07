import { useSyncExternalStore } from 'react';

/** Tiny localStorage-backed preference store shared across components. */
const listeners = new Set<() => void>();
const cache = new Map<string, string | null>();

function read(key: string): string | null {
  if (!cache.has(key)) {
    let v: string | null = null;
    try { v = window.localStorage.getItem(key); } catch { /* private mode */ }
    cache.set(key, v);
  }
  return cache.get(key)!;
}

export function setPref(key: string, value: string) {
  cache.set(key, value);
  try { window.localStorage.setItem(key, value); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function getPref(key: string, fallback: string): string {
  return read(key) ?? fallback;
}

export function usePref(key: string, fallback: string): [string, (v: string) => void] {
  const v = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => read(key) ?? fallback,
    () => fallback,
  );
  return [v, (nv: string) => setPref(key, nv)];
}

export const K = {
  sound: 'tavolo.sound',
  deck: 'tavolo.deck',
  lang: 'tavolo.lang',
  name: 'tavolo.name',
  client: 'tavolo.client',
} as const;

export function clientId(): string {
  let id = read(K.client);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    setPref(K.client, id);
  }
  return id;
}
