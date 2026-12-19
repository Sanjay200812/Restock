import { t } from '../lib/i18n';
import { useRef, useState } from 'react';
import { askStockAssistant } from '../lib/stockAssistant';
import { sortStock } from '../lib/searchTerms';
import { SparkIcon } from '../components/Icons';
import { Link } from 'react-router-dom';
import { closeRequest, createRequest, getAreas, getCategories, getMatches, getMyListings, getMyOpenOffers, getMyRequests, getOffersOnMyRequests, getOtherOpenRequests, getShops } from '../lib/api';
import { OffersOnRequest, SupplyButton } from '../components/SupplyOffers';
import { formatDateTime, formatRupees, friendlyError, itemQty, plural, quantityError, unitError } from '../lib/format';
import { UnitField } from '../components/UnitField';
import type { Area, Category, Shop, StockRequest, SupplyOffer } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, SuccessNote } from '../components/ui';

export default function AskForStock({ shop }: { shop: Shop }) {
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const shops = useAsync(getShops, []);
  const mine = useAsync(() => getMyRequests(shop.id), [shop.id]);
  const others = useAsync(() => getOtherOpenRequests(shop.id), [shop.id]);
  const myIds = (mine.data ?? []).map((r) => r.id).join(',');
  const offers = useAsync(() => getOffersOnMyRequests(myIds ? myIds.split(',') : []), [myIds]);
  const myListings = useAsync(() => getMyListings(shop.id), [shop.id]);
  const myOffers = useAsync(() => getMyOpenOffers(shop.id), [shop.id]);
  const [message, setMessage] = useState<string | null>(null);

  if (areas.loading || categories.loading) return <Loading />;
  const areaName = (id: string) => areas.data?.find((a) => a.id === id)?.name ?? '';
  const shopName = (id: string) => shops.data?.find((s) => s.id === id)?.name ?? 'A shop';
  const catLabel = (slug: string) => categories.data?.find((c) => c.slug === slug)?.label ?? slug;

  return (
    <section aria-labelledby="ask-title">
      <h1 id="ask-title">{t('Request an Item')}</h1>
      <div className="explain">
        <p>
          <strong>{t('Request an Item')}</strong>{' '}{t('posts what you need: “we need this”. StockLoop then shows matching items other shops have listed.')}</p>
        <p>
          {t('It does not place an order. To buy an item that is already listed, use')}{' '}<strong>{t('Order for Pickup')}</strong>{' '}{t('in')}{' '}
          <Link to="/">{t('Find Stock')}</Link>.
        </p>
      </div>

      <RequestForm
        areas={areas.data ?? []}
        categories={categories.data ?? []}
        defaultAreaId={shop.area_id}
        onSaved={async (msg) => {
          setMessage(msg);
          await mine.reload();
        }}
      />

      <h2>{t('Your open requests')}</h2>
      <SuccessNote>{message}</SuccessNote>
      <ErrorNote>{mine.error}</ErrorNote>
      {mine.loading ? (
        <Loading />
      ) : !mine.data?.length ? (
        <Empty title={t('You have no open requests.')} />
      ) : (
        <ul className="item-list">
          {mine.data.map((r) => (
            <RequestCard
              key={r.id}
              request={r}
              areaName={areaName(r.area_id)}
              catLabel={catLabel(r.category)}
              shopName={shopName}
              offers={(offers.data ?? []).filter((o) => o.request_id === r.id)}
              onChosen={async (msg) => {
                setMessage(msg);
                await Promise.all([mine.reload(), offers.reload()]);
              }}
              onClosed={async () => {
                setMessage(t('Closed your request for {item}.', { item: r.item_name }));
                await mine.reload();
              }}
            />
          ))}
        </ul>
      )}

      <h2>{t('Other shops are asking for')}</h2>
      <p className="muted">{t('Have one of these? Press “I can supply this” to offer one of your listed items. The shop compares offers and chooses one.')}</p>
      <ErrorNote>{others.error}</ErrorNote>
      {others.loading ? (
        <Loading />
      ) : !others.data?.length ? (
        <Empty title={t('No other shops are asking for stock right now.')} />
      ) : (
        <ul className="simple-list request-list">
          {others.data.map((r) => (
            <li key={r.id} data-testid="other-request">
              <span>
                <strong>{shopName(r.shop_id)}</strong>{' '}{t('needs')}{' '}<strong>{r.item_name}</strong> — {plural(r.quantity, r.unit)}{' '}{t('in')}{' '}
                {areaName(r.area_id)}{' '}{t('by')}{' '}{formatDateTime(r.needed_by)}
              </span>
              <SupplyButton
                request={r}
                myListings={myListings.data ?? []}
                myOffer={(myOffers.data ?? []).find((o) => o.request_id === r.id)}
                buyerName={shopName(r.shop_id)}
                areaName={areaName(r.area_id)}
                onChanged={async (msg) => {
                  setMessage(msg);
                  await myOffers.reload();
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RequestCard({
  request: r,
  areaName,
  catLabel,
  shopName,
  offers,
  onChosen,
  onClosed,
}: {
  request: StockRequest;
  areaName: string;
  catLabel: string;
  shopName: (id: string) => string;
  offers: SupplyOffer[];
  onChosen: (msg: string) => Promise<void>;
  onClosed: () => Promise<void>;
}) {
  const matches = useAsync(() => getMatches(r.id), [r.id]);
  const [error, setError] = useState<string | null>(null);
  return (
    <li className="card">
      <div className="row-between">
        <h3>
          {itemQty(r.item_name, r.quantity, r.unit)}
        </h3>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            try {
              await closeRequest(r.id);
              await onClosed();
            } catch (e) {
              setError(friendlyError(e));
            }
          }}
        >
          {t('Close request')}</button>
      </div>
      <p className="muted">
        {catLabel} · {areaName}{' '}{t('· Needed by')}{' '}{formatDateTime(r.needed_by)}
      </p>
      <ErrorNote>{error || matches.error}</ErrorNote>
      <h4>{t('Offers from nearby shops')}</h4>
      <OffersOnRequest request={r} offers={offers} onChosen={(msg) => void onChosen(msg)} />
      <h4>{t('Matching listings')}</h4>
      <p className="hint">
        {t('Same item name, category, unit and area, from other shops with at least')}{' '}{plural(r.quantity, r.unit)}{' '}{t('available. Pickup windows are shown for you to check — StockLoop does not compare them with your needed-by time.')}</p>
      {matches.loading ? (
        <Loading label={t('Looking for matches…')} />
      ) : !matches.data?.length ? (
        <Empty title={t('No matches yet.')}>
          <p>{t('We\'ll show matches here as soon as a nearby shop lists this item with enough stock.')}</p>
        </Empty>
      ) : (
        <ul className="simple-list">
          {matches.data.map((l) => (
            <li key={l.id} className="match">
              <span>
                <strong>{shopName(l.shop_id)}</strong>: {plural(l.quantity_available, l.unit)}{' '}{t('at')}{' '}{formatRupees(l.price_per_unit)}{' '}{t('per')}{' '}
                {t(l.unit)}{t('. Pickup:')}{' '}{l.pickup_window}
              </span>
              <Link className="btn btn-primary btn-small" to={`/?area=${l.area_id}&shop=${l.shop_id}`}>
                {t('Order for Pickup')}</Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function RequestForm({
  areas,
  categories,
  defaultAreaId,
  onSaved,
}: {
  areas: Area[];
  categories: Category[];
  defaultAreaId: string;
  onSaved: (msg: string) => Promise<void>;
}) {
  // "Request this item" (from a search with no stock) fills in the item, quantity, unit and area.
  const [prefill] = useState(() => new URLSearchParams(window.location.search));
  const [itemName, setItemName] = useState(() => (prefill.get('item') ?? '').slice(0, 120));
  const [category, setCategory] = useState('');
  const [areaId, setAreaId] = useState(() => {
    const a = prefill.get('area');
    return a && areas.some((x) => x.id === a) ? a : defaultAreaId;
  });
  const [quantity, setQuantity] = useState(() => (/^[1-9][0-9]{0,5}$/.test(prefill.get('qty') ?? '') ? prefill.get('qty')! : ''));
  const [unit, setUnit] = useState(() => (prefill.get('unit') ?? '').slice(0, 30));
  const [neededBy, setNeededBy] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const errors = {
    itemName: itemName.trim().length < 2 ? 'Enter the item you need.' : null,
    category: !category ? 'Choose a category.' : null,
    area: !areaId ? 'Choose an area.' : null,
    quantity: quantityError(quantity),
    unit: unitError(unit),
    neededBy: !neededBy ? 'Say when you need it by.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors) return;
    setBusy(true);
    setError(null);
    try {
      await createRequest({
        itemName: itemName.trim(),
        category,
        areaId,
        quantity: Number(quantity),
        unit: unit.trim(),
        neededBy: new Date(neededBy).toISOString(),
      });
      await onSaved(t('Posted: you need {what}.', { what: itemQty(itemName.trim(), Number(quantity), unit.trim()) }));
      setItemName('');
      setQuantity('');
      setNeededBy('');
      setSubmitted(false);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  // AI quick fill: "I need 10 kg sona masoori rice" fills item, quantity and unit,
  // and says if a nearby shop already lists it.
  const [aiText, setAiText] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<{ text: string; kind: 'ok' | 'error' } | null>(null);
  const aiAbort = useRef<AbortController | null>(null);
  async function fillWithAi() {
    const q = aiText.trim();
    if (!q || aiBusy) return;
    aiAbort.current?.abort();
    const ctl = new AbortController();
    aiAbort.current = ctl;
    setAiBusy(true);
    setAiNote(null);
    try {
      const { intent, rows: stock } = await askStockAssistant(q, areaId, ctl.signal);
      const rows = sortStock(stock, intent).exact.filter((h) => h.enough);
      if (!intent.query) {
        setAiNote({ kind: 'error', text: 'Say the item and how much, like “10 kg sona masoori rice”.' });
        return;
      }
      setItemName(intent.query.replace(/\b\w/g, (c) => c.toUpperCase()));
      if (intent.quantity) setQuantity(String(intent.quantity));
      if (intent.unit) setUnit(intent.unit);
      const areaName = areas.find((a) => a.id === areaId)?.name ?? 'your area';
      setAiNote({
        kind: 'ok',
        text: rows.length
          ? t('Filled in. {n} shops in {area} already have “{item}”. Check Find Stock before posting.', { n: rows.length, area: areaName, item: intent.query })
          : 'Filled in. Choose a category and when you need it, then post.',
      });
    } catch (e) {
      if (!ctl.signal.aborted) setAiNote({ kind: 'error', text: e instanceof Error ? e.message : 'Please try again.' });
    } finally {
      if (!ctl.signal.aborted) setAiBusy(false);
    }
  }

  return (
    <form className="card form-grid" onSubmit={submit} noValidate aria-labelledby="ask-form-title">
      <h2 id="ask-form-title" className="span-all">{t('Post what you need')}</h2>
      <div className="ai-fill span-all">
        <label htmlFor="ai-fill-input">
          <SparkIcon size={18} />{' '}{t('Describe it in your words (English, Telugu or Hindi)')}</label>
        <div className="ai-fill-row">
          <input
            id="ai-fill-input"
            value={aiText}
            maxLength={300}
            onChange={(e) => setAiText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void fillWithAi();
              }
            }}
            placeholder={t('e.g. I need 10 kg sona masoori rice')}
            autoComplete="off"
          />
          <button type="button" className="btn btn-secondary" disabled={aiBusy || !aiText.trim()} onClick={() => void fillWithAi()}>
            <SparkIcon size={18} />
            {aiBusy ? t('Reading…') : t('Fill with AI')}
          </button>
        </div>
        <div aria-live="polite">{aiNote && <p className={aiNote.kind === 'error' ? 'note note-error' : 'note'}>{aiNote.text}</p>}</div>
      </div>
      <Field label={t('Item')} htmlFor="r-item" error={show('itemName')}>
        <input id="r-item" value={itemName} onChange={(e) => setItemName(e.target.value)} maxLength={120} placeholder={t('e.g. Takeaway boxes')} />
      </Field>
      <Field label={t('Category')} htmlFor="r-category" error={show('category')}>
        <select id="r-category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('Choose…')}</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>{c.label}</option>
          ))}
        </select>
      </Field>
      <Field label={t('Area')} htmlFor="r-area" error={show('area')}>
        <select id="r-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">{t('Choose…')}</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </Field>
      <Field label={t('Quantity')} htmlFor="r-qty" error={show('quantity')}>
        <input id="r-qty" type="number" inputMode="numeric" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field label={t('Unit')} htmlFor="r-unit" error={show('unit')} hint={t('Use the same unit sellers use, e.g. pack')}>
        <UnitField id="r-unit" value={unit} onChange={setUnit} />
      </Field>
      <Field label={t('Needed by')} htmlFor="r-needed" error={show('neededBy')}>
        <input id="r-needed" type="datetime-local" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
      </Field>
      <div className="span-all">
        {submitted && hasErrors && <ErrorNote>{t('Please fix the highlighted fields.')}</ErrorNote>}
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('Posting…') : t('Post request')}
          </button>
        </div>
      </div>
    </form>
  );
}
