import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getAreas, getCategories, getMyListings, getShop, getShopInventory, getShopsInArea, offerSwap, placeOrder } from '../lib/api';
import { conditionLabels, formatRupees, friendlyError, plural, quantityError } from '../lib/format';
import { useSession } from '../lib/session';
import type { Category, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, Modal, SuccessNote } from '../components/ui';

export default function FindStock() {
  const [params, setParams] = useSearchParams();
  const areaId = params.get('area') ?? '';
  const shopId = params.get('shop') ?? '';
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);

  const setArea = (id: string) => setParams(id ? { area: id } : {});
  const setShop = (id: string) => setParams(id ? { area: areaId, shop: id } : { area: areaId });
  const areaName = areas.data?.find((a) => a.id === areaId)?.name;
  const { loading, session } = useSession();

  return (
    <section aria-labelledby="find-title">
      <h1 id="find-title">Find Stock</h1>
      <p className="lead">Choose your area, pick a nearby shop, and order exactly what you need. You pay the seller at pickup.</p>
      {!loading && !session && (
        <div className="get-started">
          <p>
            <strong>New here?</strong> Anyone can browse. To order, list your extra stock or offer swaps, sign up with Google and add
            your shop's details. It takes about a minute.
          </p>
          <p className="actions">
            <Link className="btn btn-primary" to="/signup">Get started</Link>
            <Link className="btn btn-ghost" to="/signin">I already have an account</Link>
          </p>
        </div>
      )}

      <ol className="flow" aria-label="Steps">
        <li className={areaId ? 'done' : 'current'}>1. Area{areaName ? `: ${areaName}` : ''}</li>
        <li className={shopId ? 'done' : areaId ? 'current' : ''}>2. Shop</li>
        <li className={shopId ? 'current' : ''}>3. Order for Pickup</li>
      </ol>

      <div className="card">
        <Field label="Area" htmlFor="area-select" hint="We only show shops and stock in this area.">
          {areas.loading ? (
            <Loading label="Loading areas…" />
          ) : (
            <select id="area-select" value={areaId} onChange={(e) => setArea(e.target.value)}>
              <option value="">Choose an area…</option>
              {areas.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <ErrorNote>{areas.error}</ErrorNote>
      </div>

      {areaId && !shopId && <ShopList areaId={areaId} areaName={areaName ?? ''} onPick={setShop} />}
      {areaId && shopId && (
        <Inventory
          areaId={areaId}
          areaName={areaName ?? ''}
          shopId={shopId}
          categories={categories.data ?? []}
          onBack={() => setShop('')}
        />
      )}
    </section>
  );
}

function ShopList({ areaId, areaName, onPick }: { areaId: string; areaName: string; onPick: (id: string) => void }) {
  const shops = useAsync(() => getShopsInArea(areaId), [areaId]);
  if (shops.loading) return <Loading label="Finding shops…" />;
  if (shops.error) return <ErrorNote>{shops.error}</ErrorNote>;
  if (!shops.data?.length)
    return (
      <Empty title={`No shops have stock listed in ${areaName} yet.`}>
        <p>
          Try another area, or <Link to="/ask">ask for stock</Link> so nearby shops know what you need.
        </p>
      </Empty>
    );
  return (
    <div>
      <h2>Shops with stock in {areaName}</h2>
      <ul className="tile-list">
        {shops.data.map(({ shop, itemCount }) => (
          <li key={shop.id}>
            <button type="button" className="tile" onClick={() => onPick(shop.id)}>
              <span className="tile-title">{shop.name}</span>
              <span className="tile-sub">{plural(itemCount, 'item')} listed here →</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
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

  return (
    <div>
      <div className="row-between">
        <h2>
          {seller?.name ?? 'Shop'} <span className="muted">· {areaName}</span>
        </h2>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          ← All shops in {areaName}
        </button>
      </div>
      <SuccessNote>{done}</SuccessNote>
      {isOwnShop && <p className="note">This is your shop. Other shops see these items here.</p>}

      <div className="filters" role="search">
        <Field label="Search this shop" htmlFor="search">
          <input id="search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. boxes" />
        </Field>
        <Field label="Category" htmlFor="category">
          <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {items.loading && <Loading label="Loading stock…" />}
      <ErrorNote>{items.error}</ErrorNote>
      {!items.loading && !items.error && visible.length === 0 && (
        <Empty title={items.data?.length ? 'No items match your search.' : `${seller?.name ?? 'This shop'} has no stock listed in ${areaName}.`}>
          {items.data?.length ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setSearch(''); setCategory(''); }}>
              Clear search and filters
            </button>
          ) : null}
        </Empty>
      )}

      <ul className="item-list">
        {visible.map((l) => (
          <li key={l.id} className="card item" data-testid="listing">
            <div className="item-main">
              <h3>{l.name}</h3>
              <p className="muted">
                {catLabel(l.category)} · Condition: {conditionLabels[l.condition]}
              </p>
              <dl className="facts">
                <div>
                  <dt>Available</dt>
                  <dd data-testid="available">{l.quantity_available > 0 ? plural(l.quantity_available, l.unit) : 'Out of stock'}</dd>
                </div>
                <div>
                  <dt>Price</dt>
                  <dd>
                    {formatRupees(l.price_per_unit)} per {l.unit}
                  </dd>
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
                  Finish signing up to order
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
        ))}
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
