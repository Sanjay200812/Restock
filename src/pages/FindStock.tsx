import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  getAreas,
  getCategories,
  getMyListings,
  getShop,
  getShopInventory,
  getShopWants,
  getStoresInArea,
  offerSwap,
  placeOrder,
  type StoreSummary,
} from '../lib/api';
import { conditionLabels, formatDateTime, formatRupees, friendlyError, itemQty, plural, quantityError, unitPlural } from '../lib/format';
import { detectPosition, distanceKm, nearestArea, rememberArea, rememberedArea } from '../lib/location';
import { lookFor, storeLook } from '../lib/look';
import { useSession } from '../lib/session';
import type { Area, Category, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, Modal, SuccessNote } from '../components/ui';
import { ArrowRightIcon, CartIcon, ChevronDownIcon, ChevronLeftIcon, CrosshairIcon, HeartIcon, PinIcon, SearchIcon } from '../components/Icons';
import { useBasket } from '../lib/basket';
import { StockAssistant } from '../components/StockAssistant';

type Here = { lat: number; lng: number };
type Locating =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'found'; area: Area; km: number }
  | { state: 'failed'; reason: string };

/**
 * Home, laid out like a shopping app: your area at the top (found from your
 * location, or chosen in "Choose your area"), then search and stores, then a
 * store's stock and what it wants. The location never leaves the browser.
 */
export default function FindStock() {
  const [params, setParams] = useSearchParams();
  const areaId = params.get('area') ?? '';
  const shopId = params.get('shop') ?? '';
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const [locating, setLocating] = useState<Locating>({ state: 'idle' });
  const [here, setHere] = useState<Here | null>(null);
  const [picking, setPicking] = useState(false);
  const { loading, session } = useSession();
  const area = areas.data?.find((a) => a.id === areaId);

  const setArea = (id: string) => {
    rememberArea(id);
    setParams({ area: id });
  };
  // "s" is what you typed in the area search; it is kept while you look at a store.
  const typed = params.get('s') ?? '';
  const openShop = (id: string, q?: string) =>
    setParams({ area: areaId, shop: id, ...(q ? { q } : {}), ...(typed ? { s: typed } : {}) });

  async function locate(list: Area[], fallback: boolean) {
    setLocating({ state: 'busy' });
    try {
      const pos = await detectPosition();
      const near = nearestArea(list, pos);
      if (!near) throw new Error('No areas have a map position yet.');
      setHere(pos);
      setLocating({ state: 'found', area: near.area, km: near.km });
      setArea(near.area.id);
      setPicking(false);
    } catch (e) {
      setLocating({ state: 'failed', reason: e instanceof Error ? e.message : 'Your location is not available right now.' });
      const last = rememberedArea();
      if (fallback && last && list.some((a) => a.id === last)) setParams({ area: last });
    }
  }

  // First visit with no area in the address: try the visitor's location once.
  useEffect(() => {
    if (!areas.data || areaId || locating.state !== 'idle') return;
    void locate(areas.data, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.data]);

  const status =
    locating.state === 'busy'
      ? 'Finding your location…'
      : locating.state === 'found' && locating.area.id === areaId
        ? `You're near ${locating.area.name}${locating.km >= 1 ? ` · about ${Math.round(locating.km)} km away` : ''}`
        : area
          ? 'Chosen by you'
          : '';

  return (
    <section className="home" aria-labelledby="find-title">
      <div className="home-top">
        <h1 id="find-title" className={areaId ? 'sr-only' : 'home-title'}>
          Find Stock {area ? `in ${area.name}` : 'from shops near you'}
        </h1>
        <div className="location-bar">
          <button type="button" className="location-btn" onClick={() => setPicking(true)} aria-haspopup="dialog">
            <PinIcon className="location-pin" />
            <span className="location-text">
              <span className="location-label">Your area</span>
              <strong>{area?.name ?? (areas.loading ? 'Loading…' : 'Choose area')}</strong>
            </span>
            <ChevronDownIcon size={18} />
          </button>
          <p className="location-status" role="status" data-testid="location-status">
            {status}
          </p>
        </div>
      </div>
      <ErrorNote>{areas.error}</ErrorNote>

      {!areaId && !areas.loading && (
        <Welcome
          busy={locating.state === 'busy'}
          failed={locating.state === 'failed' ? locating.reason : null}
          onLocate={() => areas.data && void locate(areas.data, false)}
          onChoose={() => setPicking(true)}
        />
      )}
      {areaId && !shopId && (
        <AreaHome
          key={areaId}
          areaId={areaId}
          areaName={area?.name ?? ''}
          initialQuery={typed}
          onSearch={(text) => setParams(text ? { area: areaId, s: text } : { area: areaId }, { replace: true })}
          categories={categories.data ?? []}
          onOpen={openShop}
          onOtherArea={() => setPicking(true)}
        />
      )}
      {areaId && shopId && (
        <Inventory
          key={shopId}
          areaId={areaId}
          areaName={area?.name ?? ''}
          shopId={shopId}
          initialSearch={params.get('q') ?? ''}
          categories={categories.data ?? []}
          // Back to the store list keeps what you searched for ("rice" stays in the box).
          onBack={() => setParams(typed ? { area: areaId, s: typed } : { area: areaId })}
        />
      )}

      {!loading && !session && (
        <aside className="join-banner" aria-label="For shop owners">
          <div>
            <strong>Run a shop with extra stock?</strong>
            <span>List it for nearby shops in a few minutes. Buyers pay you at pickup.</span>
          </div>
          <div className="join-actions">
            <Link className="btn btn-primary" to="/signup">
              Get started
            </Link>
            <Link className="btn btn-ghost" to="/signin">
              Sign in
            </Link>
          </div>
        </aside>
      )}

      {picking && areas.data && (
        <Modal title="Choose your area" onClose={() => setPicking(false)}>
          <AreaPicker
            areas={areas.data}
            currentId={areaId}
            here={here}
            busy={locating.state === 'busy'}
            failed={locating.state === 'failed' ? locating.reason : null}
            onLocate={() => void locate(areas.data!, false)}
            onPick={(id) => {
              setLocating({ state: 'idle' });
              setArea(id);
              setPicking(false);
            }}
          />
        </Modal>
      )}
    </section>
  );
}

function Welcome({ busy, failed, onLocate, onChoose }: { busy: boolean; failed: string | null; onLocate: () => void; onChoose: () => void }) {
  return (
    <div className="welcome rise">
      <p className="welcome-lead">
        Kirana stores, bakeries, cafes and suppliers near you list the stock they have spare. Order it, pick it up the same day and pay the
        seller at pickup.
      </p>
      <div className="welcome-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={onLocate} disabled={busy}>
          <CrosshairIcon size={18} />
          {busy ? 'Finding your location…' : 'Use my current location'}
        </button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={onChoose}>
          <SearchIcon size={18} />
          Search for your area
        </button>
      </div>
      {failed && <p className="welcome-note">{failed} Search for your area instead.</p>}
      <ol className="how">
        <li>
          <span className="how-num">1</span>
          <strong>Choose your area</strong>
          <span>Guntur, Narasaraopet or Mothadaka.</span>
        </li>
        <li>
          <span className="how-num">2</span>
          <strong>Open a store</strong>
          <span>See its stock, prices, pickup times and what it needs.</span>
        </li>
        <li>
          <span className="how-num">3</span>
          <strong>Order or swap</strong>
          <span>The seller holds it for you. Pay at pickup.</span>
        </li>
      </ol>
    </div>
  );
}

/** "Choose your area": search box, current location, and the list of areas. */
function AreaPicker({
  areas,
  currentId,
  here,
  busy,
  failed,
  onLocate,
  onPick,
}: {
  areas: Area[];
  currentId: string;
  here: Here | null;
  busy: boolean;
  failed: string | null;
  onLocate: () => void;
  onPick: (id: string) => void;
}) {
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const shown = areas
    .filter((a) => a.name.toLowerCase().includes(q.trim().toLowerCase()))
    .map((a) => ({
      a,
      km: here && a.latitude != null && a.longitude != null ? distanceKm(here, { lat: a.latitude, lng: a.longitude }) : null,
    }))
    .sort((x, y) => (x.km ?? 0) - (y.km ?? 0) || x.a.name.localeCompare(y.a.name));
  return (
    <div className="picker">
      <label className="search-box">
        <SearchIcon size={18} />
        <span className="sr-only">Search for your area</span>
        <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for your area" />
      </label>
      <button type="button" className="picker-locate" onClick={onLocate} disabled={busy}>
        <CrosshairIcon size={18} />
        <span>
          <strong>{busy ? 'Finding your location…' : 'Use my current location'}</strong>
          <span className="muted small">{failed ?? 'Picks the nearest area for you'}</span>
        </span>
      </button>
      <ul className="picker-list" aria-label="Areas">
        {shown.map(({ a, km }) => (
          <li key={a.id}>
            <button type="button" className={`picker-item${a.id === currentId ? ' on' : ''}`} aria-current={a.id === currentId || undefined} onClick={() => onPick(a.id)}>
              <PinIcon size={18} />
              <span className="picker-name">{a.name}</span>
              {km !== null && <span className="muted small">{km < 1 ? 'Here' : `${Math.round(km)} km`}</span>}
            </button>
          </li>
        ))}
        {!shown.length && <li className="muted picker-empty">No area called “{q}” yet.</li>}
      </ul>
    </div>
  );
}

/** An area: search across its stores, filter by category, and the store list. */
function AreaHome({
  areaId,
  areaName,
  initialQuery,
  categories,
  onOpen,
  onOtherArea,
  onSearch,
}: {
  areaId: string;
  areaName: string;
  initialQuery: string;
  onSearch: (text: string) => void;
  categories: Category[];
  onOpen: (shopId: string, q?: string) => void;
  onOtherArea: () => void;
}) {
  const { session } = useSession();
  const stores = useAsync(() => getStoresInArea(areaId, Boolean(session)), [areaId, Boolean(session)]);
  const [q, setQ] = useState(initialQuery);
  const [cat, setCat] = useState('');
  const list = stores.data ?? [];
  const used = categories.filter((c) => list.some((s) => s.items.some((i) => i.category === c.slug)));
  const query = q.trim().toLowerCase();
  const filtering = Boolean(query || cat);
  const matches = useMemo(
    () =>
      list
        .flatMap((s) => s.items.map((i) => ({ i, s })))
        .filter(({ i }) => (!cat || i.category === cat) && (!query || i.name.toLowerCase().includes(query)))
        .sort((x, y) => x.i.name.localeCompare(y.i.name) || x.i.price_per_unit - y.i.price_per_unit),
    [list, query, cat],
  );

  return (
    <div>
      <div className="area-tools">
        <label className="search-box search-main">
          <SearchIcon size={20} />
          <span className="sr-only">Search items in {areaName}</span>
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              onSearch(e.target.value.trim());
            }}
            placeholder="Search rice, oil, soap…"
          />
        </label>
        <StockAssistant areaId={areaId} areaName={areaName} onOpen={onOpen} />
      </div>
      {used.length > 0 && (
        <div className="cat-row" role="group" aria-label="Categories">
          <button type="button" className={`cat${!cat ? ' on' : ''}`} aria-pressed={!cat} onClick={() => setCat('')}>
            All
          </button>
          {used.map((c) => (
            <button key={c.slug} type="button" className={`cat${cat === c.slug ? ' on' : ''}`} aria-pressed={cat === c.slug} onClick={() => setCat(cat === c.slug ? '' : c.slug)}>
              <span className="cat-dot" style={{ background: lookFor(c.slug).tint }} aria-hidden="true" />
              {c.label}
            </button>
          ))}
        </div>
      )}

      {stores.loading ? (
        <SkeletonGrid />
      ) : stores.error ? (
        <ErrorNote>{stores.error}</ErrorNote>
      ) : filtering ? (
        <ItemResults matches={matches} query={q.trim()} areaName={areaName} onOpen={onOpen} onOtherArea={onOtherArea} />
      ) : (
        <StoreGrid stores={list} areaName={areaName} onOpen={onOpen} />
      )}
    </div>
  );
}

function ItemResults({
  matches,
  query,
  areaName,
  onOpen,
  onOtherArea,
}: {
  matches: { i: StoreSummary['items'][number]; s: StoreSummary }[];
  query: string;
  areaName: string;
  onOpen: (shopId: string, q?: string) => void;
  onOtherArea: () => void;
}) {
  return (
    <div>
      <div className="section-head">
        <h2>{query ? `Results for “${query}”` : 'Items'}</h2>
        <span className="muted">{plural(matches.length, 'item')}</span>
      </div>
      {!matches.length ? (
        <Empty title={`Nothing like that in ${areaName} right now.`}>
          <p>Post a request so nearby sellers can offer it, or look in another area.</p>
          <div className="actions empty-actions">
            <Link className="btn btn-primary" to={query ? `/ask?item=${encodeURIComponent(query)}` : '/ask'}>
              Request this item
            </Link>
            <button type="button" className="btn btn-secondary" onClick={onOtherArea}>
              Try another area
            </button>
          </div>
        </Empty>
      ) : (
        <ul className="result-list">
          {matches.map(({ i, s }, n) => (
            <li key={`${s.shop.id}-${i.name}-${n}`} className="rise" style={{ ['--d' as string]: Math.min(n, 8) }}>
              <button type="button" className="result" onClick={() => onOpen(s.shop.id, i.name)}>
                <span className="cat-dot big" style={{ background: lookFor(i.category).tint }} aria-hidden="true" />
                <span className="result-main">
                  <strong>{i.name}</strong>
                  <span className="muted small">{s.shop.name}</span>
                </span>
                <span className="result-price">
                  {formatRupees(i.price_per_unit)}
                  <span className="muted small"> / {i.unit}</span>
                </span>
                <ArrowRightIcon size={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function StoreGrid({ stores, areaName, onOpen }: { stores: StoreSummary[]; areaName: string; onOpen: (id: string) => void }) {
  if (!stores.length)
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
        <span className="muted">{plural(stores.length, 'store')}</span>
      </div>
      <ul className="tile-list store-grid">
        {stores.map(({ shop, itemCount, preview, wantCount }, i) => {
          const look = storeLook(shop.business_type);
          return (
            <li key={shop.id} className="rise" style={{ ['--d' as string]: Math.min(i, 8) }}>
              <button type="button" className="store-card" onClick={() => onOpen(shop.id)}>
                <span className="store-head">
                  <span className="store-avatar" style={{ background: look.from }} aria-hidden="true">
                    {shop.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="store-title">
                    <span className="tile-title">{shop.name}</span>
                    <span className="store-meta">{look.label}</span>
                  </span>
                </span>
                <span className="store-preview">{preview.length ? preview.join(' · ') : 'No stock listed yet'}</span>
                <span className="store-stats">
                  <span className="stat stat-stock">{plural(itemCount, 'item')} in stock</span>
                  {wantCount !== null && wantCount > 0 && <span className="stat stat-want">Needs {plural(wantCount, 'item')}</span>}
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
    <ul className="tile-list store-grid" aria-label="Loading">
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
  initialSearch,
  categories,
  onBack,
}: {
  areaId: string;
  areaName: string;
  shopId: string;
  initialSearch: string;
  categories: Category[];
  onBack: () => void;
}) {
  const { session, shop: myShop } = useSession();
  const basket = useBasket();
  const items = useAsync(() => getShopInventory(shopId, areaId), [shopId, areaId]);
  const shopName = useAsync(() => getShop(shopId), [shopId]);
  const wants = useAsync(() => (session ? getShopWants(shopId) : Promise.resolve(null)), [shopId, Boolean(session)]);
  const [search, setSearch] = useState(initialSearch);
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
      <button type="button" className="back-link" onClick={onBack}>
        <ChevronLeftIcon size={18} />
        All stores in {areaName}
      </button>
      <div className="store-banner rise">
        <span className="store-avatar lg" style={{ background: look.from }} aria-hidden="true">
          {(seller?.name ?? ' ').trim().charAt(0).toUpperCase()}
        </span>
        <div>
          <h2>{seller?.name ?? 'Store'}</h2>
          <p className="banner-sub">
            {look.label} · {areaName}
          </p>
        </div>
      </div>
      <SuccessNote>{done}</SuccessNote>
      {isOwnShop && <p className="note">This is your store. Other shops see these items here.</p>}

      <section aria-labelledby="wants-title" className="wants">
        <h3 id="wants-title">What {seller?.name ?? 'this store'} wants</h3>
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
              <li key={w.id} className="want">
                <span className="cat-dot big" style={{ background: lookFor(w.category).tint }} aria-hidden="true" />
                <span className="want-text">
                  <strong>{w.item_name}</strong>
                  <span className="muted">
                    {' '}
                    · {plural(w.quantity, w.unit)} · by {formatDateTime(w.needed_by)}
                  </span>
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
        {visible.map((l, i) => (
          <li key={l.id} className="card item good-card rise" data-testid="listing" style={{ ['--tint' as string]: lookFor(l.category).tint, ['--d' as string]: Math.min(i, 8) }}>
            {session && !isOwnShop && (
              <button
                type="button"
                className={`icon-btn heart good-heart${basket.isSaved(l.id) ? ' on' : ''}`}
                aria-label={basket.isSaved(l.id) ? `Remove ${l.name} from saved` : `Save ${l.name}`}
                aria-pressed={basket.isSaved(l.id)}
                onClick={() => void basket.toggleSaved(l.id, l.name)}
              >
                <HeartIcon size={20} filled={basket.isSaved(l.id)} />
              </button>
            )}
            <div className="item-main">
              <p className="good-cat">
                <span className="cat-dot" aria-hidden="true" />
                {catLabel(l.category)} · {conditionLabels[l.condition]}
              </p>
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
                  <button
                    type="button"
                    className="btn btn-secondary btn-cart"
                    onClick={() => void basket.addToCart(l.id, l.name, 1)}
                    disabled={basket.inCart(l.id) >= l.quantity_available}
                  >
                    <CartIcon size={18} />
                    {basket.inCart(l.id) ? `In cart (${basket.inCart(l.id)}) · Add 1` : 'Add to cart'}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => setOrdering(l)}>
                    Order for Pickup
                  </button>
                  <button type="button" className="btn btn-link" onClick={() => setSwapping(l)}>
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
        `Order sent: ${itemQty(listing.name, n, listing.unit)} for ${formatRupees(total)}. ${sellerName} needs to accept it. Track it in My Deals.`,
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
          <Field label={`How many ${unitPlural(listing.unit)}?`} htmlFor="order-qty" error={qty !== '' ? qErr : null}>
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
              {busy ? 'Sending request…' : 'Send request'}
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
        `Swap offered: ${itemQty(offered.name, Number(offerQty), offered.unit)} for ${itemQty(listing.name, Number(qty), listing.unit)}. ${sellerName} needs to accept it.`,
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
          <Field label={`You want (${unitPlural(listing.unit)})`} htmlFor="swap-qty" error={qErr}>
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
            <Field label={`How many ${unitPlural(offered.unit)} you offer`} htmlFor="swap-offer-qty" error={oErr}>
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
