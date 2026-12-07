import { useCallback } from 'react';
import { usePref, K, getPref } from '../lib/prefs';
import { core } from './core';

export type Lang = 'it' | 'en';
export type Dict = Record<string, string>;
export type Strings = { en: Dict; it: Dict };

const dicts: Record<Lang, Dict> = { en: { ...core.en }, it: { ...core.it } };

/** Game modules register their own strings next to their code. */
export function addStrings(s: Strings) {
  Object.assign(dicts.en, s.en);
  Object.assign(dicts.it, s.it);
}

function defaultLang(): Lang {
  return (navigator.language || 'it').toLowerCase().startsWith('it') ? 'it' : 'en';
}

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = dicts[lang][key] ?? dicts.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function useI18n() {
  const [stored, setLang] = usePref(K.lang, '');
  const lang: Lang = stored === 'it' || stored === 'en' ? stored : defaultLang();
  // Stable per language, so components can memoize on `t`.
  const t = useCallback((key: string, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang]);
  return { lang, setLang: (l: Lang) => setLang(l), t };
}

export function currentLang(): Lang {
  const s = getPref(K.lang, '');
  return s === 'it' || s === 'en' ? s : defaultLang();
}
