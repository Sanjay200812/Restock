import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useBasket } from '../lib/basket';
import { formatRupees, plural } from '../lib/format';
import { useSession } from '../lib/session';
import { askStockAssistant } from '../lib/stockAssistant';
import { CartIcon, SparkIcon } from './Icons';
import { Modal } from './ui';

const EXAMPLES = ['10 kg sona masoori rice', '5 litres sunflower oil', 'tea powder 2 packs', '50 paper cups'];

type Result = Awaited<ReturnType<typeof askStockAssistant>>;

/**
 * "Ask AI": describe what you need in your own words (English or Telugu).
 * The AI only turns the question into a search (item, quantity, unit); the
 * stock itself is read from StockLoop with the shopper's own sign-in.
 */
type Props = { areaId: string; areaName: string; onOpen: (shopId: string, query: string) => void };

/** Inline "Ask AI" button beside the search box. */
export function StockAssistant(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-ghost stock-ai-trigger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <SparkIcon size={18} />
        {t('Ask AI')}</button>
      {open && <StockAssistantDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export function StockAssistantDialog({ areaId, areaName, onOpen, onClose }: Props & { onClose: () => void }) {
  const { session, shop } = useSession();
  const signedIn = Boolean(session);
  const basket = useBasket();
  const open = true;
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  function close() {
    controller.current?.abort();
    setPending(false);
    onClose();
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || pending) return;
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setPending(true);
    setResult(null);
    setError('');
    try {
      setResult(await askStockAssistant(q, areaId, request.signal));
    } catch (e) {
      if (!request.signal.aborted) setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      if (!request.signal.aborted) setPending(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
  }

  return (
    <>
      {open && (
        <Modal title={t('Ask AI')} onClose={close}>
          {
            <form className="stock-ai-form" onSubmit={submit}>
              <p>
                {t('Find stock in')}{' '}<strong>{areaName}</strong>{t('. Ask in English, Telugu or Hindi.')}</p>
              <label htmlFor="stock-ai-question">{t('What do you need?')}</label>
              <input
                id="stock-ai-question"
                ref={input}
                value={question}
                maxLength={300}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t('e.g. I need 8 packs of takeaway boxes')}
                autoComplete="off"
              />
              {!result && !pending && (
                <div className="ai-chips" aria-label={t('Examples')}>
                  {EXAMPLES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => {
                        setQuestion(ex);
                        void ask(ex);
                      }}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              )}
              <button className="btn btn-primary" disabled={pending || !question.trim()}>
                <SparkIcon size={18} />
                {pending ? t('Checking stock…') : t('Find stock')}
              </button>
              <small>{t('StockLoop AI reads only your question. Don’t include phone numbers or other private details.')}</small>
              <div aria-live="polite">
                {error && <p className="note note-error">{error}</p>}
                {result &&
                  (!result.intent.query ? (
                    <p className="note">{t('Tell me the item you need, and how much. For example “5 litres sunflower oil”.')}</p>
                  ) : result.rows.length === 0 ? (
                    <p className="note">
                      {t('No store in')}{' '}{areaName}{' '}{t('has')}{' '}{result.intent.quantity > 1 ? `${result.intent.quantity} ${result.intent.unit || ''} of ` : ''}“{result.intent.query}{t('” right now. Try another word or a smaller quantity, or post it in')}{' '}<Link to="/ask">{t('Request an Item')}</Link>.
                    </p>
                  ) : (
                    <>
                      <p>
                        {plural(result.rows.length, 'match')}{' '}{t('for')}{' '}<strong>{result.intent.query}</strong>
                        {result.intent.quantity > 1 ? ` (${result.intent.quantity}${result.intent.unit ? ` ${result.intent.unit}` : ''})` : ''}{t('. Cheapest first.')}</p>
                      <ul className="stock-ai-results">
                        {result.rows.map((row, i) => {
                          const shopName = (Array.isArray(row.shops) ? row.shops[0]?.name : row.shops?.name) ?? 'Store';
                          const own = shop?.id === row.shop_id;
                          return (
                            <li key={row.id} style={{ animationDelay: `${i * 50}ms` }}>
                              <strong>{row.name}</strong>
                              <span>
                                {shopName} · {formatRupees(Number(row.price_per_unit))}{' '}{t('per')}{' '}{t(row.unit)} · {plural(Number(row.quantity_available), row.unit)}{' '}{t('available')}</span>
                              <div className="stack-actions">
                                {!signedIn && (
                                  <Link className="btn btn-secondary btn-small" to="/signin" onClick={close}>
                                    {t('Sign in to order')}</Link>
                                )}
                                {!own && shop && (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-small"
                                    onClick={() => void basket.addToCart(row.id, row.name, Math.min(result.intent.quantity, Number(row.quantity_available)))}
                                  >
                                    <CartIcon size={16} />
                                    {t('Add')}{' '}{result.intent.quantity > 1 ? result.intent.quantity : ''}{' '}{t('to cart')}</button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-small"
                                  onClick={() => {
                                    close();
                                    onOpen(row.shop_id, row.name);
                                  }}
                                >
                                  {t('View store')}</button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </>
                  ))}
              </div>
            </form>
          }
        </Modal>
      )}
    </>
  );
}
