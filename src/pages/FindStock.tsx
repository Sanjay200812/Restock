import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAreas, getCategories, getMyListings, getShop, getShopInventory, getShopWants, getStoresInArea, offerSwap, placeOrder } from '../lib/api';
import { conditionLabels, formatDateTime, formatRupees, friendlyError, plural, quantityError } from '../lib/format';
import { detectPosition, nearestArea, rememberArea, rememberedArea } from '../lib/location';
import { lookFor, storeLook } from '../lib/look';
import { useSession } from '../lib/session';
import type { Area, Category, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, Modal, SuccessNote } from '../components/ui';

type Locating = { state: 'idle' | 'busy' } | { state: 'found'; area: Area; km: number } | { state: 'failed'; reason: string };

/**
 * Home: where are you? → stores in that area → a store's stock and what it wants.
 * The area comes from the address bar, else the visitor's location (asked once,
 * compared with town centres in the browser), else the last area chosen.
 */
export default function FindStock() {
  const [params, setParams] = useSearchParams();
  const areaId = params.get('area') ?? '';
  const shopId = params.get('shop') ?? '';
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const [locating, setLocating] = useState<Locating>({ state: 'idle' });
  const { loading, session } = useSession();

  const setArea = (id: string) => {
    if (id) rememberArea(id);
    setParams(id ? { area: id } : {});
  };
  const setShop = (id: string) => setParams(id ? { area: areaId, shop: id } : { area: areaId });
  const area = areas.data?.find((a) => a.id === areaId);

  async function locate(list: Area[]) {
    setLocating({ state: 'busy' });
    try {
      const here = await detectPosition();
      const near = nearestArea(list, here);
      if (!near) throw new Error('No areas have a map position yet.');
      setLocating({ state: 'found', area: near.area, km: near.km });
      setArea(near.area.id);
    } catch (e) {
      const reason = e instanceof Error ? e.message : 'Your location is not available right now.';
      setLocating({ state: 'failed', reason });
      // Fall back to the area chosen last time, if any.
      const last = rememberedArea();
      if (last && list.some((a) => a.id === last)) setParams({ area: last });
    }
  }

  // First visit with no area chosen: try the visitor's location once.
  useEffect(() => {
    if (!areas.data || areaId || locating.state !== 'idle') return;
    void locate(areas.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.data]);

  return (
    <section aria-labelledby="find-title" className="home">
      <div className={`hero${shopId ? ' hero-mini' : areaId ? ' hero-compact' : ''}`}>
        <GoodsBackdrop />
        <div className="hero-copy" hidden={Boolean(shopId)}>
          <p className="eyebrow">Kirana stores · bakeries · cafes · suppliers</p>
          <h1 id="find-title">
            Find Stock <span className="hero-accent">from shops near you</span>
          </h1>
          <p className="lead">Buy, sell or swap extra stock with stores in your area. Pick it up today and pay the seller at pickup.</p>
          {!loading && !session && (
            <p className="actions hero-actions">
              <Link className="btn btn-primary" to="/signup">Get started</Link>
              <Link className="btn btn-glass" to="/signin">I have an account</Link>
            </p>
          )}
        </div>

        <div className="where card-glass" aria-labelledby="where-title">
          <h2 id="where-title" className="where-title">
            <span aria-hidden="true">📍 </span>
            {area ? <>Your area: <strong>{area.name}</strong></> : 'Where are you?'}
          </h2>
          <p className="where-status" role="status" data-testid="location-status">
            {locating.state === 'busy' && 'Finding your location…'}
            {locating.state === 'found' &&
              `You're near ${locating.area.name}${locating.km >= 1 ? ` (about ${Math.round(locating.km)} km from the centre)` : ''}.`}
            {locating.state === 'failed' && `${locating.reason} Choose your area below.`}
            {locating.state === 'idle' && (areaId ? 'Showing the area you chose.' : 'Choose your area below.')}
          </p>
          {areas.loading ? (
            <Loading label="Loading areas…" />
          ) : (
            <div className="area-chips" role="group" aria-label="Choose an area" data-count={areas.data?.length ?? 0}>
              {areas.data?.map((a) => (
                <button key={a.id} type="button" className={`chip${a.id === areaId ? ' on' : ''}`} aria-pressed={a.id === areaId} onClick={() => { setLocating({ state: 'idle' }); setArea(a.id); }}>
                  {a.name}
                </button>
              ))}
              <button type="button" className="chip chip-locate" onClick={() => areas.data && void locate(areas.data)} disabled={locating.state === 'busy'}>
                <span aria-hidden="true">🎯 </span>
                {locating.state === 'busy' ? 'Locating…' : 'Use my location'}
              </button>
            </div>
          )}
          <ErrorNote>{areas.error}</ErrorNote>
        </div>
      </div>

      <ol className="flow" aria-label="Steps">
        <li className={areaId ? 'done' : 'current'}>1. Area{area ? `: ${area.name}` : ''}</li>
        <li className={shopId ? 'done' : areaId ? 'current' : ''}>2. Store</li>
        <li className={shopId ? 'current' : ''}>3. Stock &amp; wants</li>
      </ol>

      {areaId && !shopId && <StoreGrid areaId={areaId} areaName={area?.name ?? ''} onPick={setShop} />}
      {areaId && shopId && (
        <Inventory areaId={areaId} areaName={area?.name ?? ''} shopId={shopId} categories={categories.data ?? []} onBack={() => setShop('')} />
      )}
      {!areaId && !areas.loading && <HowItWorks />}
    </section>
  );
}

/** Floating goods drifting behind the hero. Decorative only. */
function GoodsBackdrop() {
  const goods = ['🌾', '🫙', '📦', '🌶️', '☕', '🍪', '🧼', '🥤', '🧂', '🛒', '🍚', '🥜'];
  return (
    <div className="goods-backdrop" aria-hidden="true">
      {goods.map((g, i) => (
        <span key={i} className="float-good" style={{ ['--i' as string]: i }}>
          {g}
        </span>
      ))}
    </div>
  );
}

function HowItWorks() {
  const steps = [
    ['📍', 'Choose your area', 'We find stores near you, or pick a town yourself.'],
    ['🏪', 'Open a store', 'See its extra stock, prices and what it is looking for.'],
    ['🤝', 'Order or swap', 'The seller holds it for you. Pay at pickup.'],
  ];
  return (
    <ul className="how">
      {steps.map(([icon, title, text], i) => (
        <li key={title} className="how-step reveal" style={{ ['--d' as string]: i }}>
          <span className="how-icon" aria-hidden="true">{icon}</span>
          <strong>{title}</strong>
          <span className="muted">{text}</span>
        </li>
      ))}
    </ul>
  );
}

function StoreGrid({ areaId, areaName, onPick }: { areaId: string; areaName: string; onPick: (id: string) => void }) {
  const { session } = useSession();
  const stores = useAsync(() => getStoresInArea(areaId, Boolean(session)), [areaId, Boolean(session)]);
  if (stores.loading) return <SkeletonGrid />;
  if (stores.error) return <ErrorNote>{stores.error}</ErrorNote>;
  if (!stores.data?.length)
    return (
      <Empty title={`No stores in ${areaName} yet.`}>
        <p>
          Try another area, or <Link to="/signup">add your store</Link> and be the first here.
        </p>
      </Empty>
    );
  return (
    <div>
      <div className="section-head">
        <h2>Stores in {areaName}</h2>
        <span className="muted">{plural(stores.data.length, 'store')}</span>
      </div>
      <ul className="tile-list store-grid">
        {stores.data.map(({ shop, itemCount, preview, wantCount }, i) => {
          const look = storeLook(shop.business_type);
          return (
            <li key={shop.id} className="reveal" style={{ ['--d' as string]: i % 6 }}>
              <button type="button" className="store-card" onClick={() => onPick(shop.id)}>
                <span className="store-cover" style={{ background: `linear-gradient(135deg, ${look.from}, ${look.to})` }} aria-hidden="true">
                  <span className="store-icon">{look.icon}</span>
                </span>
                <span className="store-body">
                  <span className="tile-title">{shop.name}</span>
                  <span className="store-meta">
                    {look.label}
                  </span>
                  <span className="store-preview">{preview.length ? preview.join(' · ') : 'No stock listed yet'}</span>
                  <span className="store-stats">
                    <span className="stat stat-stock">{plural(itemCount, 'item')} in stock</span>
                    {wantCount !== null && wantCount > 0 && <span className="stat stat-want">Wants {plural(wantCount, 'item')}</span>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SkeletonGrid() {
  return (
    <ul className="tile-list store-grid" aria-label="Loading stores">
      {[0, 1, 2].map((i) => (
        <li key={i} className="skeleton" />
      ))}
    </ul>
  );
}

function Inventory({
  areaId,
  areaName,
  shopId,
  categories,
  onBack,
}: {
  areaId: string;
  areaName: string;
  shopId: string;
  categories: Category[];
  onBack: () => void;
}) {
  const { session, shop: myShop } = useSession();
  const items = useAsync(() => getShopInventory(shopId, areaId), [shopId, areaId]);
  const shopName = useAsync(() => getShop(shopId), [shopId]);
  const wants = useAsync(() => (session ? getShopWants(shopId) : Promise.resolve(null)), [shopId, Boolean(session)]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [ordering, setOrdering] = useState<Listing | null>(null);
  const [swapping, setSwapping] = useState<Listing | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (items.data ?? []).filter(
      (l) => (!category || l.category === category) && (!q || l.name.toLowerCase().includes(q) || (l.notes ?? '').toLowerCase().includes(q)),
    );
  }, [items.data, search, category]);

  const seller: Shop | null = shopName.data ?? null;
  const catLabel = (slug: string) => categories.find((c) => c.slug === slug)?.label ?? slug;
  const isOwnShop = myShop?.id === shopId;
  const look = storeLook(seller?.business_type);
  const usedCategories = categories.filter((c) => (items.data ?? []).some((l) => l.category === c.slug));

  return (
    <div>
      <div className="store-banner reveal" style={{ background: `linear-gradient(135deg, ${look.from}, ${look.to})` }}>
        <span className="store-banner-icon" aria-hidden="true">{look.icon}</span>
        <div>
          <h2>
            {seller?.name ?? 'Store'} <span className="banner-area">· {areaName}</span>
          </h2>
          <p className="banner-sub">
            {look.label}
          </p>
        </div>
        <button type="button" className="btn btn-glass" onClick={onBack}>
          ← All stores in {areaName}
        </button>
      </div>
      <SuccessNote>{done}</SuccessNote>
      {isOwnShop && <p className="note">This is your store. Other shops see these items here.</p>}

      <section aria-labelledby="wants-title" className="wants reveal">
        <h3 id="wants-title">
          <span aria-hidden="true">🔎 </span>What {seller?.name ?? 'this store'} wants
        </h3>
        {!session ? (
          <p className="muted">
            <Link to="/signin">Sign in</Link> to see what this store is looking for.
          </p>
        ) : wants.loading ? (
          <Loading />
        ) : !wants.data?.length ? (
          <p className="muted">Nothing right now.</p>
        ) : (
          <ul className="want-list">
            {wants.data.map((w) => (
              <li key={w.id} className="want" style={{ ['--tint' as string]: lookFor(w.category).tint }}>
                <span className="want-icon" aria-hidden="true">{lookFor(w.category).icon}</span>
                <span>
                  <strong>{w.item_name}</strong>
                  <span className="muted"> · {plural(w.quantity, w.unit)} · by {formatDateTime(w.needed_by)}</span>
                </span>
                {!isOwnShop && myShop && (
                  <Link className="btn btn-small btn-secondary" to="/list">
                    I have this
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="section-head">
        <h3>In stock</h3>
        <span className="muted">{items.data ? plural(items.data.length, 'item') : ''}</span>
      </div>
      <div className="filters" role="search">
        <Field label="Search this store" htmlFor="search">
          <input id="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. rice, oil, boxes" />
        </Field>
        <Field label="Category" htmlFor="category">
          <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {(usedCategories.length ? usedCategories : categories).map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {items.loading && <SkeletonGrid />}
      <ErrorNote>{items.error}</ErrorNote>
      {!items.loading && !items.error && visible.length === 0 && (
        <Empty title={items.data?.length ? 'No items match your search.' : `${seller?.name ?? 'This store'} has no stock listed in ${areaName}.`}>
          {items.data?.length ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setSearch(''); setCategory(''); }}>
              Clear search and filters
            </button>
          ) : null}
        </Empty>
      )}

      <ul className="item-list goods-grid">
        {visible.map((l, i) => {
          const g = lookFor(l.category);
          return (
            <li key={l.id} className="card item good-card reveal" data-testid="listing" style={{ ['--tint' as string]: g.tint, ['--d' as string]: i % 6 }}>
              <span className="good-art" aria-hidden="true">{g.icon}</span>
              <div className="item-main">
                <p className="good-cat">{catLabel(l.category)} · {conditionLabels[l.condition]}</p>
                <h3>{l.name}</h3>
                <p className="good-price">
                  {formatRupees(l.price_per_unit)} <span className="muted">per {l.unit}</span>
                </p>
                <dl className="facts">
                  <div>
                    <dt>Available</dt>
                    <dd data-testid="available">{l.quantity_available > 0 ? plural(l.quantity_available, l.unit) : 'Out of stock'}</dd>
                  </div>
                  <div>
                    <dt>Pickup window</dt>
                    <dd>{l.pickup_window}</dd>
                  </div>
                </dl>
                {l.notes && <p className="item-notes">{l.notes}</p>}
              </div>
              <div className="item-actions">
                {isOwnShop ? (
                  <span className="muted">Your listing</span>
                ) : l.quantity_available <= 0 ? (
                  <span className="muted">Out of stock</span>
                ) : !session ? (
                  <Link className="btn btn-primary" to="/signin">
                    Sign in to order
                  </Link>
                ) : !myShop ? (
                  <Link className="btn btn-primary" to="/setup">
                    Create your account to order
                  </Link>
                ) : (
                  <>
                    <button type="button" className="btn btn-primary" onClick={() => setOrdering(l)}>
                      Order for Pickup
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => setSwapping(l)}>
                      Offer Swap
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {ordering && (
        <OrderDialog
          listing={ordering}
          sellerName={seller?.name ?? 'the seller'}
          areaName={areaName}
          onClose={() => setOrdering(null)}
          onPlaced={(msg) => {
            setOrdering(null);
            setDone(msg);
            void items.reload();
          }}
        />
      )}
      {swapping && myShop && (
        <SwapDialog
          listing={swapping}
          myShopId={myShop.id}
          sellerName={seller?.name ?? 'the seller'}
          onClose={() => setSwapping(null)}
          onPlaced={(msg) => {
            setSwapping(null);
            setDone(msg);
          }}
        />
      )}
    </div>
  );
}

function OrderDialog({
  listing,
  sellerName,
  areaName,
  onClose,
  onPlaced,
}: {
  listing: Listing;
  sellerName: string;
  areaName: string;
  onClose: () => void;
  onPlaced: (msg: string) => void;
}) {
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [step, setStep] = useState<'enter' | 'review'>('enter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const qErr = quantityError(qty, listing.quantity_available, listing.unit);
  const n = qErr ? 0 : Number(qty);
  const total = n * Number(listing.price_per_unit);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await placeOrder(listing.id, n, note);
      onPlaced(
        `Order sent: ${plural(n, listing.unit)} of ${listing.name} for ${formatRupees(total)}. ${sellerName} needs to accept it. Track it in My Deals.`,
      );
    } catch (e) {
      setError(friendlyError(e));
      setStep('enter');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={step === 'enter' ? `Order ${listing.name}` : 'Review your order'} onClose={onClose}>
      {step === 'enter' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!qErr) setStep('review');
          }}
          noValidate
        >
          <p>
            {plural(listing.quantity_available, listing.unit)} available at {formatRupees(listing.price_per_unit)} per {listing.unit}.
          </p>
          <Field label={`How many ${listing.unit}s?`} htmlFor="order-qty" error={qty !== '' ? qErr : null}>
            <input
              id="order-qty"
              inputMode="numeric"
              type="number"
              min={1}
              max={listing.quantity_available}
              step={1}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              aria-invalid={Boolean(qErr)}
              aria-describedby={qErr ? 'order-qty-error' : undefined}
              autoFocus
            />
          </Field>
          <Field label="Note to seller (optional)" htmlFor="order-note">
            <input id="order-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <p className="total">
            Total: <strong>{qErr ? '—' : formatRupees(total)}</strong>
          </p>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={Boolean(qErr)}>
              Review order
            </button>
          </div>
        </form>
      ) : (
        <div>
          <dl className="review">
            <div><dt>Item</dt><dd>{listing.name}</dd></div>
            <div><dt>Quantity</dt><dd>{plural(n, listing.unit)}</dd></div>
            <div><dt>Price</dt><dd>{formatRupees(listing.price_per_unit)} per {listing.unit}</dd></div>
            <div><dt>Total</dt><dd><strong data-testid="review-total">{formatRupees(total)}</strong></dd></div>
            <div><dt>Seller</dt><dd>{sellerName}, {areaName}</dd></div>
            <div><dt>Pickup window</dt><dd>{listing.pickup_window}</dd></div>
            {note && <div><dt>Note</dt><dd>{note}</dd></div>}
          </dl>
          <p className="note">
            <strong>No payment now.</strong> You pay {sellerName} directly when you pick up. Stock is only held for you after the seller
            accepts.
          </p>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={() => setStep('enter')} disabled={busy}>
              ← Change
            </button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={busy}>
              {busy ? 'Placing order…' : 'Place order'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function SwapDialog({
  listing,
  myShopId,
  sellerName,
  onClose,
  onPlaced,
}: {
  listing: Listing;
  myShopId: string;
  sellerName: string;
  onClose: () => void;
  onPlaced: (msg: string) => void;
}) {
  const mine = useAsync(() => getMyListings(myShopId), [myShopId]);
  const [qty, setQty] = useState('1');
  const [offerId, setOfferId] = useState('');
  const [offerQty, setOfferQty] = useState('1');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offerable = (mine.data ?? []).filter((l) => l.quantity_available > 0);
  const offered = offerable.find((l) => l.id === offerId);
  const qErr = quantityError(qty, listing.quantity_available, listing.unit);
  const oErr = offered ? quantityError(offerQty, offered.quantity_available, offered.unit) : 'Choose one of your listings.';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (qErr || oErr || !offered) return;
    setBusy(true);
    setError(null);
    try {
      await offerSwap(listing.id, Number(qty), offered.id, Number(offerQty), note);
      onPlaced(
        `Swap offered: ${plural(Number(offerQty), offered.unit)} of ${offered.name} for ${plural(Number(qty), listing.unit)} of ${listing.name}. ${sellerName} needs to accept it.`,
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Offer a swap for ${listing.name}`} onClose={onClose}>
      {mine.loading ? (
        <Loading />
      ) : offerable.length === 0 ? (
        <Empty title="You have no stock to offer yet.">
          <p>
            <Link to="/list">List some extra stock</Link> first, then come back to offer it in a swap.
          </p>
        </Empty>
      ) : (
        <form onSubmit={submit} noValidate>
          <p>Instead of paying, offer some of your own listed stock. Nothing is held until {sellerName} accepts.</p>
          <Field label={`You want (${listing.unit}s)`} htmlFor="swap-qty" error={qErr}>
            <input id="swap-qty" type="number" inputMode="numeric" min={1} step={1} max={listing.quantity_available} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="You offer" htmlFor="swap-offer">
            <select id="swap-offer" value={offerId} onChange={(e) => setOfferId(e.target.value)}>
              <option value="">Choose one of your listings…</option>
              {offerable.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({plural(l.quantity_available, l.unit)} available)
                </option>
              ))}
            </select>
          </Field>
          {offered && (
            <Field label={`How many ${offered.unit}s you offer`} htmlFor="swap-offer-qty" error={oErr}>
              <input id="swap-offer-qty" type="number" inputMode="numeric" min={1} step={1} max={offered.quantity_available} value={offerQty} onChange={(e) => setOfferQty(e.target.value)} />
            </Field>
          )}
          <Field label="Note to seller (optional)" htmlFor="swap-note">
            <input id="swap-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <ErrorNote>{error}</ErrorNote>
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || Boolean(qErr || oErr)}>
              {busy ? 'Sending…' : 'Send swap offer'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
