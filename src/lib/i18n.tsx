import { Fragment, createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { te } from './lang/te';
import { hi } from './lang/hi';

/**
 * English, Telugu and Hindi, in simple words. Every visible text goes through t():
 * the English text is the key, and missing words fall back to English.
 *
 * The choice is kept on this phone or computer and, when signed in, on the account,
 * so a new device of the same shop opens in the same language without asking.
 */
export type Lang = 'en' | 'te' | 'hi';

export const LANGS: { code: Lang; name: string; english: string }[] = [
  { code: 'en', name: 'English', english: 'English' },
  { code: 'te', name: 'తెలుగు', english: 'Telugu' },
  { code: 'hi', name: 'हिंदी', english: 'Hindi' },
];

const KEY = 'stockloop-lang';
const DICTS: Record<Exclude<Lang, 'en'>, Record<string, string>> = { te, hi };

const isLang = (x: unknown): x is Lang => x === 'en' || x === 'te' || x === 'hi';

function stored(): Lang | null {
  try {
    const v = localStorage.getItem(KEY);
    return isLang(v) ? v : null;
  } catch {
    return null;
  }
}

let current: Lang = stored() ?? 'en';

/** Translate an English text. {name} parts are filled from vars. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const out = current === 'en' ? text : (DICTS[current][text] ?? text);
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** "1 item" / "3 items" in the chosen language (Telugu and Hindi use one word). */
export function tCount(n: number, one: string, many: string): string {
  return t(n === 1 ? one : many, { n });
}

export function currentLang(): Lang {
  return current;
}

/**
 * True for a phone or computer that used StockLoop before languages were added:
 * those keep English and are not asked (they can still change it in the menu).
 */
function usedBefore(): boolean {
  try {
    return Object.keys(localStorage).some((k) => k === 'stockloop.area' || k === 'stockloop-accounts' || /^sb-.+-auth-token$/.test(k));
  } catch {
    return false;
  }
}

interface LangState {
  lang: Lang;
  /** True until this device has a language (only new devices are asked). */
  needsChoice: boolean;
  setLang: (l: Lang) => void;
}

const Ctx = createContext<LangState>({ lang: 'en', needsChoice: false, setLang: () => {} });

export function LanguageProvider({ children, userLang, onSave }: { children: ReactNode; userLang?: string | null; onSave?: (l: Lang) => void }) {
  const [lang, setLangState] = useState<Lang>(current);
  const [needsChoice, setNeedsChoice] = useState(() => stored() === null && !usedBefore());

  const apply = useCallback((l: Lang, save: boolean) => {
    current = l;
    try {
      localStorage.setItem(KEY, l);
    } catch {
      /* private mode: this visit only */
    }
    setLangState(l);
    setNeedsChoice(false);
    if (save) onSave?.(l);
  }, [onSave]);

  // A signed-in account that already chose a language: use it on this device too.
  useEffect(() => {
    if (isLang(userLang) && stored() === null) apply(userLang, false);
  }, [userLang, apply]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <Ctx.Provider value={{ lang, needsChoice, setLang: (l) => apply(l, true) }}>
      {/* Changing the language draws every page again in the new words. */}
      <Fragment key={lang}>{children}</Fragment>
    </Ctx.Provider>
  );
}

export function useLanguage() {
  return useContext(Ctx);
}
