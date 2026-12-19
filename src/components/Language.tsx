import { useEffect, type ReactNode } from 'react';
import { LANGS, LanguageProvider, currentLang, t, useLanguage, type Lang } from '../lib/i18n';
import { useSession } from '../lib/session';
import { supabase } from '../lib/supabase';
import { Modal } from './ui';

/** Keeps the chosen language on the signed-in account (its Supabase user details). */
function saveToAccount(l: Lang) {
  if (!supabase) return;
  void supabase.auth.getSession().then(({ data }) => {
    if (data.session && data.session.user.user_metadata?.lang !== l) void supabase!.auth.updateUser({ data: { lang: l } });
  });
}

/** The language for the whole app, linked to the signed-in account. */
export function LanguageRoot({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const userLang = (session?.user.user_metadata?.lang as string | undefined) ?? null;
  return (
    <LanguageProvider userLang={userLang} onSave={saveToAccount}>
      <SyncToAccount userLang={userLang} signedIn={Boolean(session)} />
      {children}
    </LanguageProvider>
  );
}

/** A language chosen before signing in is kept on the account after signing in. */
function SyncToAccount({ userLang, signedIn }: { userLang: string | null; signedIn: boolean }) {
  const { needsChoice } = useLanguage();
  useEffect(() => {
    if (signedIn && !needsChoice && userLang !== currentLang()) {
      let chosen = false;
      try {
        chosen = localStorage.getItem('stockloop-lang') !== null;
      } catch {
        /* ignore */
      }
      if (chosen) saveToAccount(currentLang());
    }
  }, [signedIn, userLang, needsChoice]);
  return null;
}

/** Asked once, on a new phone or computer, after the intro: which language to use. */
export function LanguageAsk() {
  const { setLang } = useLanguage();
  return (
    <Modal title="Choose your language · భాష ఎంచుకోండి · भाषा चुनें" onClose={() => setLang('en')}>
      <p className="muted">You can change it any time from the menu. · మెనూలో ఎప్పుడైనా మార్చుకోవచ్చు. · मेनू में कभी भी बदल सकते हैं।</p>
      <div className="lang-choices">
        {LANGS.map((l) => (
          <button key={l.code} type="button" className="lang-choice" lang={l.code} onClick={() => setLang(l.code)}>
            <strong>{l.name}</strong>
            {l.code !== 'en' && <span className="muted small">{l.english}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** English · తెలుగు · हिंदी buttons, for the menus, the footer and My account. */
export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useLanguage();
  return (
    <div className={`lang-switch${compact ? ' lang-switch-compact' : ''}`} role="group" aria-label={t('Language')}>
      {!compact && <span className="lang-switch-label">{t('Language')}</span>}
      <div className="lang-switch-buttons">
        {LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            lang={l.code}
            aria-pressed={lang === l.code}
            className={lang === l.code ? 'on' : ''}
            onClick={() => lang !== l.code && setLang(l.code)}
          >
            {l.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Small language picker for the top bar before signing in (and on the sign-in
 * pages). A normal dropdown, so it works the same with touch, mouse and keyboard.
 */
export function LanguagePicker() {
  const { lang, setLang } = useLanguage();
  const current = LANGS.find((l) => l.code === lang) ?? LANGS[0];
  const short: Record<Lang, string> = { en: 'EN', te: 'తె', hi: 'हि' };
  return (
    <label className="lang-picker">
      <span className="sr-only">{t('Language')}</span>
      {/* What shows: globe + the language (short on phones). The real dropdown sits on top, invisible. */}
      <span className="lang-picker-face" aria-hidden="true">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z" />
        </svg>
        <span className="lang-picker-long" lang={current.code}>{current.name}</span>
        <span className="lang-picker-short" lang={current.code}>{short[current.code]}</span>
        <svg className="lang-picker-caret" width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
      </span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} data-testid="lang-picker">
        {LANGS.map((l) => (
          <option key={l.code} value={l.code} lang={l.code}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}
