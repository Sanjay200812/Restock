import { t } from '../lib/i18n';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getCartListings, placeOrder, type ListingWithShop } from '../lib/api';
import { useBasket } from '../lib/basket';
import { formatRupees, friendlyError, plural } from '../lib/format';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Loading, SuccessNote } from '../components/ui';
import { CartIcon, MinusIcon, PlusIcon, TrashIcon } from '../components/Icons';
import type { Shop } from '../lib/types';
import { ItemPhoto } from '../components/ItemPhoto';

type Result = { ok: string[]; failed: { name: string; reason: string }[]; stuck: string[] };

/**
 * The cart: items from one or more stores. "Send requests" sends one order request
 * per item; each store then accepts (and holds the stock) or declines, and you pay
 * each store at pickup.
 */
export default function Cart({ shop }: { shop: Shop }) {
  const { cart, setQuantity } = useBasket();
  const ids = useMemo(() => cart.map((l) => l.listing_id).sort(), [cart]);
  const listings = useAsync(() => getCartListings(ids), [ids.join(',')]);
  const [placing, setPlacing] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [note, setNote] = useState('');
  // Items already sent in this visit. They never go out twice, even if removing
  // them from the cart afterwards fails.
  const sent = useRef(new Set<string>());

  const lines = useMemo(() => {
    const byId = new Map((listings.data ?? []).map((l) => [l.id, l]));
    return cart
      .map((c) => ({ qty: c.quantity, l: byId.get(c.listing_id) }))
      .filter((x): x is { qty: number; l: ListingWithShop } => Boolean(x.l) && !sent.current.has(x.l!.id));
  }, [cart, listings.data]);

  const groups = useMemo(() => {
    const m = new Map<string, { shopName: string; lines: typeof lines }>();
    for (const x of lines) {
      const g = m.get(x.l.shop_id) ?? { shopName: x.l.shops?.name ?? 'Store', lines: [] };
      g.lines.push(x);
      m.set(x.l.shop_id, g);
    }
    return [...m.entries()];
  }, [lines]);

  const unavailable = lines.filter((x) => x.l.status !== 'active' || x.qty > x.l.quantity_available);
  const total = lines.reduce((sum, x) => sum + x.qty * Number(x.l.price_per_unit), 0);

  async function placeAll() {
    setPlacing(true);
    const r: Result = { ok: [], failed: [], stuck: [] };
    for (const x of lines) {
      if (sent.current.has(x.l.id)) continue;
      try {
        await placeOrder(x.l.id, x.qty, note.trim());
      } catch (e) {
        r.failed.push({ name: x.l.name, reason: friendlyError(e) });
        continue;
      }
      sent.current.add(x.l.id);
      r.ok.push(x.l.name);
      // The request is sent; tidying the cart may fail, but it is hidden here either way.
      if (!(await setQuantity(x.l.id, 0).catch(() => false))) r.stuck.push(x.l.name);
    }
    setResult(r);
    setPlacing(false);
    void listings.reload();
  }

  return (
    <section className="page" aria-labelledby="cart-title">
      <header className="page-head">
        <h1 id="cart-title">{t('Your cart')}</h1>
        <p className="lead">{t('Ordering as')}{' '}{shop.name}{t('. Each store accepts or declines your request; pay each store at pickup.')}</p>
      </header>

      {result && result.ok.length > 0 && (
        <SuccessNote>
          {result.ok.length === 1 ? t('Request sent.') : t('{n} requests sent.', { n: result.ok.length })}{' '}{t('Wait for the seller to accept; nothing is held until they do. Follow them in')}{' '}
          <Link to="/deals">{t('My Deals')}</Link>.
        </SuccessNote>
      )}
      {result && result.stuck.length > 0 && (
        <ErrorNote>
          {t('Already sent, but still saved in your cart:')}{' '}{result.stuck.join(', ')}{t('. Don\'t send')}{' '}{result.stuck.length === 1 ? 'it' : 'them'}{' '}{t('again; remove from the cart later.')}</ErrorNote>
      )}
      {result?.failed.map((f) => (
        <ErrorNote key={f.name}>
          {f.name}: {f.reason}
        </ErrorNote>
      ))}

      {listings.loading && !listings.data ? (
        <Loading />
      ) : listings.error ? (
        <ErrorNote>{listings.error}</ErrorNote>
      ) : !lines.length ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <CartIcon size={28} />
          </span>
          <p className="empty-title">{t('Your cart is empty')}</p>
          <p className="muted">{t('Browse stores in your area and add the stock you need.')}</p>
          <Link className="btn btn-primary" to="/">
            {t('Find Stock')}</Link>
        </div>
      ) : (
        <div className="cart-layout">
          <div className="cart-groups">
            {groups.map(([shopId, g]) => (
              <section key={shopId} className="panel cart-group rise" aria-label={t('Items from {shop}', { shop: g.shopName })}>
                <h2 className="panel-title">{g.shopName}</h2>
                <ul className="cart-lines">
                  {g.lines.map(({ l, qty }) => {
                    const gone = l.status !== 'active';
                    const tooMany = !gone && qty > l.quantity_available;
                    return (
                      <li key={l.id} className="cart-line" data-testid="cart-line">
                        <ItemPhoto listing={l} size="sm" />
                        <div className="cart-info">
                          <strong>{l.name}</strong>
                          <span className="muted small">
                            {formatRupees(l.price_per_unit)}{' '}{t('per')}{' '}{t(l.unit)} · {l.pickup_window}
                          </span>
                          {gone && <span className="warn small">{t('No longer listed. Remove it.')}</span>}
                          {tooMany && <span className="warn small">{t('Only')}{' '}{plural(l.quantity_available, l.unit)}{' '}{t('left.')}</span>}
                        </div>
                        <div className="stepper" role="group" aria-label={t('Quantity of {item}', { item: l.name })}>
                          <button type="button" aria-label={t('One less')} onClick={() => void setQuantity(l.id, qty - 1)} disabled={placing}>
                            <MinusIcon size={16} />
                          </button>
                          <span aria-live="polite">{qty}</span>
                          <button
                            type="button"
                            aria-label={t('One more')}
                            onClick={() => void setQuantity(l.id, qty + 1)}
                            disabled={placing || gone || qty >= l.quantity_available}
                          >
                            <PlusIcon size={16} />
                          </button>
                        </div>
                        <strong className="cart-sub">{formatRupees(qty * Number(l.price_per_unit))}</strong>
                        <button type="button" className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => void setQuantity(l.id, 0)} disabled={placing}>
                          <TrashIcon size={18} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
          <aside className="panel cart-summary">
            <h2 className="panel-title">{t('Summary')}</h2>
            <dl className="sum-rows">
              <div>
                <dt>{t('Items')}</dt>
                <dd>{lines.length}</dd>
              </div>
              <div>
                <dt>{t('Stores')}</dt>
                <dd>{groups.length}</dd>
              </div>
              <div className="sum-total">
                <dt>{t('Total to pay at pickup')}</dt>
                <dd data-testid="cart-total">{formatRupees(total)}</dd>
              </div>
            </dl>
            <label className="field" htmlFor="cart-note">
              <span className="field-label">{t('Note for the sellers (optional)')}</span>
              <textarea id="cart-note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. I will come after 5 pm')} />
            </label>
            <button type="button" className="btn btn-primary btn-block" onClick={() => void placeAll()} disabled={placing || unavailable.length > 0}>
              {placing ? t('Sending requests…') : lines.length === 1 ? t('Send request') : `Send ${lines.length} requests`}
            </button>
            <p className="muted small">{t('StockLoop never takes payment. You pay each store in cash or UPI when you pick up.')}</p>
          </aside>
        </div>
      )}
    </section>
  );
}
