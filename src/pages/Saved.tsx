import { t } from '../lib/i18n';
import { Link } from 'react-router-dom';
import { getSavedListings } from '../lib/api';
import { useBasket } from '../lib/basket';
import { formatRupees, plural } from '../lib/format';
import { useSession } from '../lib/session';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Loading } from '../components/ui';
import { CartIcon, HeartIcon } from '../components/Icons';
import { ItemPhoto } from '../components/ItemPhoto';

/** Items the signed-in person saved to look at later. */
export default function Saved() {
  const { shop } = useSession();
  const { saved, toggleSaved, addToCart, inCart } = useBasket();
  const items = useAsync(() => getSavedListings(saved), [saved.join(',')]);

  return (
    <section className="page" aria-labelledby="saved-title">
      <header className="page-head">
        <h1 id="saved-title">{t('Saved items')}</h1>
        <p className="lead">{t('Items you saved to come back to. Prices and stock are shown as they are now.')}</p>
      </header>
      {items.loading && !items.data ? (
        <Loading />
      ) : items.error ? (
        <ErrorNote>{items.error}</ErrorNote>
      ) : !items.data?.length ? (
        <div className="empty-state">
          <span className="empty-icon" aria-hidden="true">
            <HeartIcon size={28} />
          </span>
          <p className="empty-title">{t('Nothing saved yet')}</p>
          <p className="muted">{t('Tap the heart on any item to keep it here.')}</p>
          <Link className="btn btn-primary" to="/">
            {t('Find Stock')}</Link>
        </div>
      ) : (
        <ul className="saved-grid">
          {items.data.map((l, i) => {
            const active = l.status === 'active' && l.quantity_available > 0;
            const own = shop?.id === l.shop_id;
            return (
              <li key={l.id} className="panel saved-card rise" style={{ ['--d' as string]: Math.min(i, 8) }} data-testid="saved-item">
                <div className="saved-top">
                  <ItemPhoto listing={l} size="sm" />
                  <div className="saved-text">
                    <strong className="saved-name">{l.name}</strong>
                    <span className="muted small">{l.shops?.name}</span>
                  </div>
                  <button type="button" className="icon-btn heart on" aria-label={t('Remove {item} from saved', { item: l.name })} aria-pressed="true" onClick={() => void toggleSaved(l.id, l.name)}>
                    <HeartIcon size={20} filled />
                  </button>
                </div>
                <p className="saved-price">
                  {formatRupees(l.price_per_unit)} <span className="muted">{t('per')}{' '}{t(l.unit)}</span>
                </p>
                <p className="muted small">{active ? `${plural(l.quantity_available, l.unit)} available · ${l.pickup_window}` : t('Out of stock or no longer listed')}</p>
                <div className="saved-actions">
                  <Link className="btn btn-ghost btn-small" to={`/?area=${l.area_id}&shop=${l.shop_id}&q=${encodeURIComponent(l.name)}`}>
                    {t('View in store')}</Link>
                  {active && !own && shop && (
                    <button type="button" className="btn btn-primary btn-small" onClick={() => void addToCart(l.id, l.name, 1)}>
                      <CartIcon size={16} />
                      {inCart(l.id) ? `In cart (${inCart(l.id)}) · add 1` : t('Add to cart')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
