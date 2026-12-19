import { t, useLanguage } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatRupees, plural } from '../lib/format';
import { isClear, readLocal, type AreaLike } from '../lib/readLocal';
import { sortStock, type Hit } from '../lib/searchTerms';
import { useSession } from '../lib/session';
import { getAreaStock, ownWords, readQuestion, searchFor, shopNameOf, type AssistantListing, type StockIntent } from '../lib/stockAssistant';
import { AUTO_SEND_MS, useVoiceSearch, voiceAvailability, type VoiceError, type VoiceLang } from '../lib/useVoiceSearch';
import { MicIcon, SparkIcon } from './Icons';
import { Modal } from './ui';
import { ItemPhoto } from './ItemPhoto';

type Props = {
  /** The area chosen on Find Stock, or null if none yet. */
  areaId: string | null;
  areaName: string;
  /** Every supported area (for "in Guntur" and for choosing one). */
  areas: AreaLike[];
  /** Open a store's page (in the area it was found in) with the item searched. */
  onOpen: (shopId: string, query: string, areaId: string) => void;
  /** Close the panel and choose another area. */
  onOtherArea: () => void;
};

/** "Ask AI" button beside the normal search on Find Stock. */
export function StockAssistant(props: Props) {
  const [open, setOpen] = useState(false);
  const { session } = useSession();
  const user = session?.user.id ?? '';
  // Switching account closes the panel (and with it any listening or pending send).
  const openedFor = useRef(user);
  useEffect(() => {
    if (open && openedFor.current !== user) setOpen(false);
  }, [user, open]);
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost stock-ai-trigger"
        aria-haspopup="dialog"
        onClick={() => {
          openedFor.current = user;
          setOpen(true);
        }}
      >
        <SparkIcon size={18} />
        {t('Ask AI')}
      </button>
      {open && <StockAssistantDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

const VOICE_LANGS: { code: VoiceLang; label: string; app: string }[] = [
  { code: 'en-IN', label: 'English', app: 'en' },
  { code: 'te-IN', label: 'తెలుగు', app: 'te' },
  { code: 'hi-IN', label: 'हिंदी', app: 'hi' },
];
const EXAMPLE: Record<VoiceLang, string> = {
  'en-IN': 'I need 8 packs of takeaway boxes',
  'te-IN': 'నాకు ఎనిమిది ప్యాకెట్ల టేక్‌అవే బాక్సులు కావాలి',
  'hi-IN': 'मुझे टेकअवे बॉक्स के आठ पैक चाहिए',
};
/** Big tappable items, so people can search without typing or speaking. */
const QUICK_ITEMS = ['takeaway boxes', 'paper cups', 'sugar', 'rice', 'tea powder', 'sunflower oil'];
const VOICE_OK = 'stockloop-voice-ok';

const voiceProblem: Record<VoiceError, string> = {
  unsupported: 'Voice search does not work in this browser.',
  insecure: 'Voice search needs a secure (https) page.',
  offline: 'Voice search needs the internet. You look offline.',
  blocked: 'The microphone is blocked for this site. Allow it in your browser settings to speak.',
  'no-mic': 'No microphone was found.',
  'no-speech': 'I did not hear anything.',
  language: 'Speech in this language does not work in this browser. Try English, or type.',
  failed: 'Voice search stopped. Please try again.',
};

/**
 * Find stock with AI, by typing or speaking. Clear requests are searched
 * directly; only unclear wording is sent (as text) to the AI, once. Every result
 * is a real listing, and nothing is ordered or posted from here.
 */
export function StockAssistantDialog({ areaId, areaName, areas, onOpen, onOtherArea, onClose }: Props & { onClose: () => void }) {
  const { lang } = useLanguage();
  const [question, setQuestion] = useState('');
  const [youSaid, setYouSaid] = useState<{ text: string; voice: boolean } | null>(null);
  const [asked, setAsked] = useState<StockIntent | null>(null);
  const [shown, setShown] = useState<StockIntent | null>(null);
  const [rows, setRows] = useState<AssistantListing[]>([]);
  const [searchArea, setSearchArea] = useState<AreaLike | null>(areaId ? { id: areaId, name: areaName } : null);
  const [needArea, setNeedArea] = useState<{ text: string; voice: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [unclear, setUnclear] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const [voiceLang, setVoiceLang] = useState<VoiceLang>(() => VOICE_LANGS.find((v) => v.app === lang)?.code ?? 'en-IN');
  const [askConsent, setAskConsent] = useState(false);
  const available = voiceAvailability();
  const voice = useVoiceSearch((text) => {
    setQuestion(text);
    void search(text, true);
  });

  useEffect(() => () => controller.current?.abort(), []);

  function close() {
    controller.current?.abort();
    voice.cancel();
    onClose();
  }

  /** The one search used by typing, speaking and the quick items. */
  async function search(text: string, spoken: boolean, chosen?: AreaLike) {
    const q = text.trim();
    if (!q) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setYouSaid({ text: q, voice: spoken });
    setError('');
    setUnclear(false);
    setAsked(null);
    setShown(null);
    setNeedArea(null);

    const read = readLocal(q, areas);
    // Keep the chosen area, unless another supported area was clearly named.
    const area = chosen ?? read.area ?? (areaId ? { id: areaId, name: areaName } : null);
    if (!area) {
      setNeedArea({ text: q, voice: spoken });
      return;
    }
    setSearchArea(area);
    setPending(true);
    try {
      const stock = await getAreaStock(area.id, request.signal);
      let intent: StockIntent;
      if (isClear(read, stock.map((r) => r.name))) {
        // Clear request: search directly, no AI.
        intent = { query: read.query, quantity: read.quantity, unit: read.unit, aliases: read.aliases, related: read.related };
      } else {
        // Unclear wording: ask the AI once to read it (text only; it never sees stock).
        try {
          const ai = await readQuestion(q, request.signal);
          intent = {
            ...ai,
            // What was clearly said is never changed by the AI.
            quantity: read.saidQuantity ? read.quantity : ai.quantity,
            unit: read.saidUnit ? read.unit : ai.unit,
          };
          const own = ownWords(q).join(' ');
          if (own && intent.query && !intent.aliases.includes(own) && own !== intent.query.toLowerCase()) intent.aliases = [...intent.aliases, own];
        } catch (err) {
          if (request.signal.aborted) return;
          if (!read.query) throw err;
          intent = { query: read.query, quantity: read.quantity, unit: read.unit, aliases: read.aliases, related: read.related };
        }
      }
      if (request.signal.aborted) return;
      if (!intent.query) setUnclear(true);
      setRows(stock);
      setAsked(intent);
      setShown(intent);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error ? t(err.message) : t('Please try again.'));
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending || !question.trim()) return;
    voice.cancel();
    void search(question, false);
  }

  function startVoice() {
    let ok = false;
    try {
      ok = localStorage.getItem(VOICE_OK) === '1';
    } catch {
      /* private mode: ask each time */
    }
    if (!ok) return setAskConsent(true);
    voice.start(voiceLang);
  }

  function editHeard() {
    const text = voice.edit();
    if (text) setQuestion(text);
    window.setTimeout(() => input.current?.focus(), 0);
  }

  const found = shown ? sortStock(rows, shown) : null;
  const full = found ? found.exact.filter((h) => h.enough) : [];
  const partly = found ? found.exact.filter((h) => !h.enough) : [];
  const want = shown ? (shown.unit ? plural(shown.quantity, shown.unit) : String(shown.quantity)) : '';
  const chips = asked ? asked.related.filter((r) => r !== shown?.query).slice(0, 4) : [];
  const where = searchArea ?? (areaId ? { id: areaId, name: areaName } : null);
  const requestLink = shown
    ? '/ask?' + new URLSearchParams({ item: shown.query, qty: String(shown.quantity), ...(shown.unit ? { unit: shown.unit } : {}), ...(where ? { area: where.id } : {}) }).toString()
    : '/ask';
  const otherArea = where && areaId && where.id !== areaId;
  const st = voice.state;
  const listening = st.kind === 'listening';
  const status =
    st.kind === 'listening' ? t('Listening…')
    : st.kind === 'heard' ? t('I heard: {text}', { text: st.text })
    : pending ? t('Searching nearby shops…')
    : st.kind === 'error' ? t(voiceProblem[st.reason])
    : '';

  return (
    <Modal title={t('Find stock with AI')} onClose={close}>
      <form className="stock-ai-form" onSubmit={submit}>
        <label htmlFor="stock-ai-question">{t('What do you need?')}</label>
        <div className="ask-row">
          <input
            ref={input}
            id="stock-ai-question"
            data-autofocus
            value={question}
            maxLength={300}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (st.kind === 'heard') voice.cancel(); // typing cancels the auto-send
            }}
            placeholder={t('8 packs of takeaway boxes')}
            autoComplete="off"
            enterKeyHint="search"
          />
          {available !== 'unsupported' && (
            <button
              type="button"
              className={`btn voice-btn${listening ? ' on' : ''}`}
              onClick={listening ? voice.done : startVoice}
              aria-pressed={listening}
              data-testid="voice-btn"
            >
              <MicIcon size={22} />
              <span>{listening ? t('Done') : t('Speak to search')}</span>
            </button>
          )}
        </div>
        {available !== 'unsupported' && (
          <div className="voice-langs" role="group" aria-label={t('Language to speak')}>
            {VOICE_LANGS.map((v) => (
              <button
                key={v.code}
                type="button"
                lang={v.app}
                aria-pressed={voiceLang === v.code}
                className={voiceLang === v.code ? 'on' : ''}
                disabled={listening}
                onClick={() => setVoiceLang(v.code)}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        <small className="muted">
          {t('Searching in {area}. English, Telugu or Hindi.', { area: where?.name || t('your area') })}{' '}
          {available !== 'unsupported' && (
            <>
              {t('Try saying:')} <span lang={voiceLang.slice(0, 2)} data-testid="voice-example">“{EXAMPLE[voiceLang]}”</span>
            </>
          )}
        </small>
        <button className="btn btn-primary" disabled={pending || !question.trim()}>
          <SparkIcon size={18} />
          {pending ? t('Checking stock…') : t('Find stock')}
        </button>
      </form>

      {/* Status changes are read out by screen readers. */}
      <p className="sr-only" role="status" aria-live="assertive">
        {status}
      </p>

      {askConsent && (
        <div className="voice-panel" data-testid="voice-consent">
          <p>
            <strong>{t('Before you speak')}</strong>
          </p>
          <p>{t('Your browser turns your voice into text. Your browser (for example Chrome) may send the audio to its online speech service to do this. StockLoop does not record, upload or keep any audio; only the text is used.')}</p>
          <div className="stack-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                try {
                  localStorage.setItem(VOICE_OK, '1');
                } catch {
                  /* ignore */
                }
                setAskConsent(false);
                voice.start(voiceLang);
              }}
            >
              <MicIcon size={18} />
              {t('Start speaking')}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setAskConsent(false)}>
              {t('Not now')}
            </button>
          </div>
        </div>
      )}

      {st.kind === 'listening' && (
        <div className="voice-panel voice-listening" data-testid="voice-listening">
          <p className="voice-status">
            <span className="voice-bars" aria-hidden="true">
              <i /><i /><i /><i />
            </span>
            <strong>{t('Listening…')}</strong>
          </p>
          <p className="voice-live" data-testid="voice-live" lang={voiceLang.slice(0, 2)}>
            {st.heard || st.interim ? (
              <>
                {st.heard} <span className="muted">{st.interim}</span>
              </>
            ) : (
              <span className="muted">{t('Say what you need, for example:')} “{EXAMPLE[voiceLang]}”</span>
            )}
          </p>
          <div className="stack-actions">
            <button type="button" className="btn btn-secondary" onClick={voice.cancel}>
              {t('Cancel')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={voice.done}>
              {t('Done')}
            </button>
          </div>
        </div>
      )}

      {st.kind === 'heard' && (
        <div className="voice-panel" data-testid="voice-heard">
          <p>
            {t('I heard:')} <strong lang={voiceLang.slice(0, 2)} data-testid="voice-heard-text">“{st.text}”</strong>
          </p>
          {st.auto ? (
            <>
              <p className="muted small">{t('Searching nearby shops in a moment…')}</p>
              <div className="voice-countdown" aria-hidden="true">
                <i style={{ animationDuration: `${AUTO_SEND_MS}ms` }} />
              </div>
            </>
          ) : (
            <>
              <p className="muted small">{t('Is this right? Search it, speak again, or edit it.')}</p>
              <button type="button" className="btn btn-primary" onClick={voice.sendNow}>
                {t('Search this')}
              </button>
            </>
          )}
          <div className="stack-actions">
            {!st.auto && (
              <button type="button" className="btn btn-secondary" onClick={() => voice.start(voiceLang)}>
                <MicIcon size={18} />
                {t('Speak again')}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={editHeard}>
              {t('Edit')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={voice.cancel}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}

      {(st.kind === 'error' || available === 'unsupported') && (
        <div className="voice-panel voice-problem" data-testid="voice-problem">
          <p>
            <strong>{t(voiceProblem[st.kind === 'error' ? st.reason : 'unsupported'])}</strong>{' '}
            {(st.kind !== 'error' || !['no-speech', 'failed'].includes(st.reason)) && t('You can tap the text box and use the microphone key on your keyboard, or tap an item below.')}
          </p>
          {st.kind === 'error' && ['no-speech', 'failed', 'offline', 'language', 'no-mic'].includes(st.reason) && (
            <button type="button" className="btn btn-primary" onClick={() => voice.start(voiceLang)}>
              <MicIcon size={18} />
              {t('Try again')}
            </button>
          )}
          <div className="ai-chips quick-items" role="group" aria-label={t('Popular items')}>
            {QUICK_ITEMS.map((item) => (
              <button key={item} type="button" onClick={() => { voice.cancel(); setQuestion(item); void search(item, false); }}>
                {item}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="stock-ai-out" aria-live="polite" aria-busy={pending}>
        {youSaid && (
          <p className="chat-you" data-testid="ai-you">
            {youSaid.voice && <MicIcon size={16} />}
            <span lang={youSaid.voice ? voiceLang.slice(0, 2) : undefined}>{youSaid.text}</span>
          </p>
        )}
        {needArea && (
          <div className="voice-panel" data-testid="ai-choose-area">
            <p>
              <strong>{t('Which area should I search?')}</strong>
            </p>
            <div className="area-choices">
              {areas.map((a) => (
                <button key={a.id} type="button" className="btn btn-secondary" onClick={() => void search(needArea.text, needArea.voice, a)}>
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {pending && <p className="muted" data-testid="ai-searching">{t('Searching nearby shops…')}</p>}
        {otherArea && shown && <p className="note" data-testid="ai-other-area">{t('Searching in {area}, as you asked.', { area: where!.name })}</p>}
        {error && <p className="note note-error">{error}</p>}
        {(unclear || (shown && !shown.query)) && (
          <p className="note" data-testid="ai-unclear">{t('Tell me the item you need, and how much. For example “8 packs of takeaway boxes”.')}</p>
        )}
        {shown && shown.query && found && (
          <>
            <p className="stock-ai-asked" data-testid="ai-asked">
              {t('Looking for')}: <strong>{shown.query}</strong> · {want}
            </p>

            {chips.length > 0 && (
              <div className="ai-related" role="group" aria-label={t('Try related searches')}>
                <span className="muted small">{t('Try related searches')}</span>
                <div className="ai-chips">
                  {chips.map((c) => (
                    <button key={c} type="button" onClick={() => setShown(searchFor(c, asked!))}>
                      {c}
                    </button>
                  ))}
                  {shown.query !== asked!.query && (
                    <button type="button" className="chip-back" onClick={() => setShown(asked)}>
                      ← {asked!.query}
                    </button>
                  )}
                </div>
              </div>
            )}

            {full.length > 0 && (
              <section aria-labelledby="ai-exact">
                <h3 id="ai-exact">{t('Matches')}</h3>
                <ResultList hits={full} want={shown} onView={(r) => { close(); onOpen(r.shop_id, r.name, where!.id); }} />
              </section>
            )}
            {partly.length > 0 && (
              <section aria-labelledby="ai-partly">
                <h3 id="ai-partly">{t('Not enough for your order')}</h3>
                <ResultList hits={partly} want={shown} onView={(r) => { close(); onOpen(r.shop_id, r.name, where!.id); }} />
              </section>
            )}
            {found.exact.length === 0 && (
              <p className="note" data-testid="ai-no-exact">
                {t('No exact match for {item}.', { item: shown.query })}
              </p>
            )}

            {found.related.length > 0 && (
              <section aria-labelledby="ai-related">
                <h3 id="ai-related">{t('Related items')}</h3>
                <p className="hint">{t('Possible alternatives. These are not the item you asked for, so check before ordering.')}</p>
                <ResultList hits={found.related} want={shown} onView={(r) => { close(); onOpen(r.shop_id, r.name, where!.id); }} />
              </section>
            )}

            {found.exact.length === 0 && found.related.length === 0 && (
              <div className="stock-ai-none" data-testid="ai-none">
                <p>
                  <strong>{t('No matching stock in this area')}</strong>
                </p>
                <div className="stack-actions">
                  <Link className="btn btn-primary btn-small" to={requestLink} onClick={close}>
                    {t('Request this item')}
                  </Link>
                  <button type="button" className="btn btn-secondary btn-small" onClick={() => { close(); onOtherArea(); }}>
                    {t('Try another area')}
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function ResultList({ hits, want, onView }: { hits: Hit<AssistantListing>[]; want: StockIntent; onView: (r: AssistantListing) => void }) {
  return (
    <ul className="stock-ai-results">
      {hits.map(({ row, enough, otherUnit }) => (
        <li key={row.id} data-testid="ai-result">
          <ItemPhoto listing={row} size="sm" className="ai-result-photo" />
          <strong>{row.name}</strong>
          <span>{shopNameOf(row) || t('Store')}</span>
          <span>
            {formatRupees(Number(row.price_per_unit))} {t('per')} {t(row.unit)} ·{' '}
            {!otherUnit && !enough
              ? t('{n} of {m} available', { n: String(row.quantity_available), m: plural(want.quantity, want.unit || row.unit) })
              : `${plural(Number(row.quantity_available), row.unit)} ${t('available')}`}
          </span>
          {row.pickup_window && (
            <span className="muted small">
              {t('Pickup')}: {row.pickup_window}
            </span>
          )}
          {otherUnit && want.unit && (
            <span className="warn small">{t('Sold by {unit}, not by {asked}.', { unit: t(row.unit), asked: t(want.unit) })}</span>
          )}
          <div className="stack-actions">
            <button type="button" className="btn btn-secondary btn-small" onClick={() => onView(row)}>
              {t('View stock')}
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
