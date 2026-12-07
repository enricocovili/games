import { forwardRef, useSyncExternalStore, MouseEvent, AnchorHTMLAttributes } from 'react';

/** Minimal history router: a handful of routes doesn't need a library. */
const subs = new Set<() => void>();
window.addEventListener('popstate', () => subs.forEach((f) => f()));

export function navigate(to: string, replace = false) {
  if (to === location.pathname + location.search) return;
  if (replace) history.replaceState(null, '', to); else history.pushState(null, '', to);
  window.scrollTo(0, 0);
  subs.forEach((f) => f());
}

export function usePath(): string {
  return useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => location.pathname, () => '/');
}

export const Link = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }>(function Link({ to, onClick, ...rest }, ref) {
  return (
    <a
      ref={ref}
      href={to}
      {...rest}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (rest.target === '_blank') return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
});

/** Match "/play/:game" style patterns. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean), s = path.split('/').filter(Boolean);
  if (p.length !== s.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) out[p[i].slice(1)] = decodeURIComponent(s[i]);
    else if (p[i] !== s[i]) return null;
  }
  return out;
}
