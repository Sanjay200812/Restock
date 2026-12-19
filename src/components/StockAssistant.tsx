import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { formatRupees, plural } from '../lib/format';
import { sortStock, type Hit } from '../lib/searchTerms';
import { askStockAssistant, searchFor, shopNameOf, type AssistantListing, type StockIntent } from '../lib/stockAssistant';
import { SparkIcon } from './Icons';
import { Modal } from './ui';
import { ItemPhoto } from './ItemPhoto';

type Props = {
  areaId: string;
  areaName: string;
  /** Open a store's page with the item searched. */
  onOpen: (shopId: string, query: string) => void;
  /** Close the panel and choose another area. */
  onOtherArea: () => void;
};

/** "Ask AI" button beside the normal search on Find Stock. */
export function StockAssistant(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-ghost stock-ai-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <SparkIcon size={18} />
        {t('Ask AI')}
      </button>
      {open && <StockAssistantDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * Find stock with AI. The AI only reads the question (item, quantity, unit,
 * other names, alternatives). Every result is a real listing read from StockLoop,
 * and nothing is ordered from here.
 */
export function StockAssistantDialog({ areaId, areaName, onOpen, onOtherArea, onClose }: Props & { onClose: () => void }) {
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState<StockIntent | null>(null);
  const [shown, setShown] = useState<StockIntent | null>(null);
  const [rows, setRows] = useState<AssistantListing[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  function close() {
    controller.current?.abort();
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || pending) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setError('');
    setAsked(null);
    setShown(null);
    try {
      const res = await askStockAssistant(q, areaId, request.signal);
      setRows(res.rows);
      setAsked(res.intent);
      setShown(res.intent);
    } catch (err) {
      if (!request.signal.aborted) setError(err instanceof Error ? t(err.message) : t('Please try again.'));
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  const found = shown ? sortStock(rows, shown) : null;
  const want = shown ? (shown.unit ? plural(shown.quantity, shown.unit) : String(shown.quantity)) : '';
  const chips = asked ? asked.related.filter((r) => r !== shown?.query).slice(0, 4) : [];
  const requestLink = shown
    ? '/ask?' + new URLSearchParams({ item: shown.query, qty: String(shown.quantity), ...(shown.unit ? { unit: shown.unit } : {}), area: areaId }).toString()
    : '/ask';

  return (
    <Modal title={t('Find stock with AI')} onClose={close}>
      <form className="stock-ai-form" onSubmit={submit}>
        <label htmlFor="stock-ai-question">{t('What do you need?')}</label>
        <input
          id="stock-ai-question"
          data-autofocus
          value={question}
          maxLength={300}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={t('8 packs of takeaway boxes')}
          autoComplete="off"
          enterKeyHint="search"
        />
        <small className="muted">
          {t('Searching in {area}. English, Telugu or Hindi.', { area: areaName })}
        </small>
        <button className="btn btn-primary" disabled={pending || !question.trim()}>
          <SparkIcon size={18} />
          {pending ? t('Checking stock…') : t('Find stock')}
        </button>
      </form>

      <div className="stock-ai-out" aria-live="polite" aria-busy={pending}>
        {error && <p className="note note-error">{error}</p>}
        {shown && !shown.query && (
          <p className="note">{t('Tell me the item you need, and how much. For example “8 packs of takeaway boxes”.')}</p>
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

            {found.exact.length > 0 ? (
              <section aria-labelledby="ai-exact">
                <h3 id="ai-exact">{t('Exact matches')}</h3>
                <ResultList hits={found.exact} want={shown} onView={(r) => { close(); onOpen(r.shop_id, r.name); }} />
              </section>
            ) : (
              <p className="note" data-testid="ai-no-exact">
                {t('No exact match for {item}.', { item: shown.query })}
              </p>
            )}

            {found.related.length > 0 && (
              <section aria-labelledby="ai-related">
                <h3 id="ai-related">{t('Related items')}</h3>
                <p className="hint">{t('Possible alternatives. These are not the item you asked for, so check before ordering.')}</p>
                <ResultList hits={found.related} want={shown} onView={(r) => { close(); onOpen(r.shop_id, r.name); }} />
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
            {formatRupees(Number(row.price_per_unit))} {t('per')} {t(row.unit)} · {plural(Number(row.quantity_available), row.unit)} {t('available')}
          </span>
          {row.pickup_window && (
            <span className="muted small">
              {t('Pickup')}: {row.pickup_window}
            </span>
          )}
          {otherUnit && want.unit && (
            <span className="warn small">{t('Sold by {unit}, not by {asked}.', { unit: t(row.unit), asked: t(want.unit) })}</span>
          )}
          {!otherUnit && !enough && (
            <span className="warn small">{t('Only {n} left, you asked for {m}.', { n: plural(Number(row.quantity_available), row.unit), m: plural(want.quantity, want.unit || row.unit) })}</span>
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
