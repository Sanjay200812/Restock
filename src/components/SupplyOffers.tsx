import { t } from '../lib/i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { chooseOffer, getListingNow, offerToSupply, withdrawOffer } from '../lib/api';
import { formatDateTime, formatRupees, friendlyError, itemQty, plural } from '../lib/format';
import type { Listing, StockRequest, SupplyOffer } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { ErrorNote, Field, Loading, Modal } from './ui';

/** A datetime-local value ("2026-12-20T14:30") for a Date, in local time. */
function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Buyer: the offers on one of my requests, cheapest first, to compare and choose one. */
export function OffersOnRequest({ request, offers, onChosen }: { request: StockRequest; offers: SupplyOffer[]; onChosen: (msg: string) => void }) {
  const [choosing, setChoosing] = useState<SupplyOffer | null>(null);
  if (!offers.length) {
    return <p className="muted small">{t('No offers yet. Nearby shops that have it can offer to supply it.')}</p>;
  }
  return (
    <>
      <ul className="offer-list" data-testid="offers">
        {offers.map((o) => (
          <li key={o.id} className="offer" data-testid="offer">
            <div>
              <strong>{o.shops?.name ?? t('A shop')}</strong>
              <span>{o.listings?.name ?? request.item_name}</span>
            </div>
            <dl className="facts compact">
              <div>
                <dt>{t('Quantity')}</dt>
                <dd>{plural(o.quantity, request.unit)}{o.quantity < request.quantity ? ` (${t('part of it')})` : ''}</dd>
              </div>
              <div>
                <dt>{t('Price')}</dt>
                <dd>{formatRupees(o.unit_price)} {t('per')} {t(request.unit)}</dd>
              </div>
              <div>
                <dt>{t('Total (paid at pickup)')}</dt>
                <dd><strong>{formatRupees(o.unit_price * o.quantity)}</strong></dd>
              </div>
              <div>
                <dt>{t('Ready for pickup by')}</dt>
                <dd>{formatDateTime(o.pickup_by)}</dd>
              </div>
            </dl>
            {o.note && <p className="muted small">“{o.note}”</p>}
            <button type="button" className="btn btn-primary btn-small" onClick={() => setChoosing(o)}>
              {t('Choose this offer')}
            </button>
          </li>
        ))}
      </ul>
      {choosing && (
        <ChooseOfferDialog
          offer={choosing}
          request={request}
          onClose={() => setChoosing(null)}
          onDone={(msg) => {
            setChoosing(null);
            onChosen(msg);
          }}
        />
      )}
    </>
  );
}

/** Recheck the offer against the listing as it is now, then confirm one order. */
function ChooseOfferDialog({ offer, request, onClose, onDone }: { offer: SupplyOffer; request: StockRequest; onClose: () => void; onDone: (msg: string) => void }) {
  const now = useAsync(() => getListingNow(offer.listing_id), [offer.listing_id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seller = offer.shops?.name ?? t('the seller');
  const l = now.data;
  const price = l ? Math.min(Number(offer.unit_price), Number(l.price_per_unit)) : Number(offer.unit_price);
  const problems: string[] = [];
  if (!now.loading && !l) problems.push(t('The seller no longer lists this item.'));
  if (l && l.quantity_available < offer.quantity) problems.push(t('Only {n} left now. Ask the seller for a new offer.', { n: plural(l.quantity_available, l.unit) }));
  if (new Date(offer.pickup_by) <= new Date()) problems.push(t('This offer’s pickup time has passed. Ask for a new offer.'));
  if (new Date(offer.pickup_by) > new Date(request.needed_by)) problems.push(t('The pickup time is after you need it.'));

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await chooseOffer(offer.id, price);
      onDone(t('Order sent to {shop}: {what} for {total}. Wait for them to accept. Track it in My Deals.', {
        shop: seller,
        what: itemQty(l?.name ?? request.item_name, offer.quantity, request.unit),
        total: formatRupees(price * offer.quantity),
      }));
    } catch (e) {
      setError(friendlyError(e));
      void now.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('Check and confirm')} onClose={onClose}>
      {now.loading ? (
        <Loading label={t('Checking the latest stock and price…')} />
      ) : (
        <div className="stack">
          <p>{t('We checked the stock and price again just now.')}</p>
          <dl className="facts">
            <div><dt>{t('Seller')}</dt><dd>{seller}</dd></div>
            <div><dt>{t('Item')}</dt><dd>{l?.name ?? request.item_name}</dd></div>
            <div><dt>{t('Quantity')}</dt><dd>{plural(offer.quantity, request.unit)}</dd></div>
            <div>
              <dt>{t('Price')}</dt>
              <dd>
                {formatRupees(price)} {t('per')} {t(request.unit)}
                {price < Number(offer.unit_price) && <> · <span className="good">{t('lower than offered')}</span></>}
              </dd>
            </div>
            <div><dt>{t('Total (paid at pickup)')}</dt><dd><strong>{formatRupees(price * offer.quantity)}</strong></dd></div>
            <div><dt>{t('Ready for pickup by')}</dt><dd>{formatDateTime(offer.pickup_by)}</dd></div>
            <div><dt>{t('You need it by')}</dt><dd>{formatDateTime(request.needed_by)}</dd></div>
            {l && <div><dt>{t('Pickup at')}</dt><dd>{l.pickup_window}</dd></div>}
          </dl>
          {problems.map((p) => (
            <p key={p} className="note note-error">{p}</p>
          ))}
          <ErrorNote>{error}</ErrorNote>
          <p className="hint">{t('This sends one order to the seller. Pay at pickup. Your request closes and the other offers end.')}</p>
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={busy || problems.length > 0} onClick={() => void confirm()}>
              {busy ? t('Sending…') : t('Confirm order')}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>{t('Back')}</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Seller: "I can supply this" on another shop's request, or my open offer on it. */
export function SupplyButton({
  request,
  myListings,
  myOffer,
  buyerName,
  areaName,
  onChanged,
}: {
  request: StockRequest;
  myListings: Listing[];
  myOffer: SupplyOffer | undefined;
  buyerName: string;
  areaName: string;
  onChanged: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (myOffer) {
    return (
      <div className="my-offer">
        <span className="small">
          {t('You offered {what} at {price} per {unit}.', { what: plural(myOffer.quantity, request.unit), price: formatRupees(myOffer.unit_price), unit: t(request.unit) })}
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={async () => {
            setError(null);
            try {
              await withdrawOffer(myOffer.id);
              onChanged(t('Offer withdrawn.'));
            } catch (e) {
              setError(friendlyError(e));
            }
          }}
        >
          {t('Withdraw offer')}
        </button>
        <ErrorNote>{error}</ErrorNote>
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn btn-secondary btn-small" onClick={() => setOpen(true)}>
        {t('I can supply this')}
      </button>
      {open && (
        <SupplyDialog
          request={request}
          myListings={myListings}
          buyerName={buyerName}
          areaName={areaName}
          onClose={() => setOpen(false)}
          onSent={(msg) => {
            setOpen(false);
            onChanged(msg);
          }}
        />
      )}
    </>
  );
}

function SupplyDialog({
  request,
  myListings,
  buyerName,
  areaName,
  onClose,
  onSent,
}: {
  request: StockRequest;
  myListings: Listing[];
  buyerName: string;
  areaName: string;
  onClose: () => void;
  onSent: (msg: string) => void;
}) {
  // Only listings in the same area, sold by the same unit, with stock to spare.
  const fit = myListings.filter(
    (l) => l.area_id === request.area_id && l.unit.trim().toLowerCase() === request.unit.trim().toLowerCase() && l.quantity_available > 0,
  );
  // Start with the item that best matches what they asked for (same words first, then same category).
  const words = (x: string) => new Set(x.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const asked = words(request.item_name);
  const score = (l: Listing) =>
    [...words(l.name)].filter((w) => asked.has(w) || asked.has(w.replace(/e?s$/, '')) || asked.has(w + 's')).length * 10 + (l.category === request.category ? 1 : 0);
  const best = [...fit].sort((a, b) => score(b) - score(a))[0];
  const [listingId, setListingId] = useState(best?.id ?? '');
  const listing = fit.find((l) => l.id === listingId);
  const [qty, setQty] = useState(() => String(Math.min(request.quantity, best?.quantity_available ?? request.quantity)));
  const [price, setPrice] = useState(() => (best ? String(best.price_per_unit) : ''));
  const [pickupBy, setPickupBy] = useState('');
  const [note, setNote] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const n = Number(qty);
  const p = Number(price);
  const when = pickupBy ? new Date(pickupBy) : null;
  const errors = {
    listing: !listing ? t('Choose one of your items.') : null,
    qty: !/^\d+$/.test(qty) || n < 1 ? t('Enter a whole number, 1 or more.')
      : n > request.quantity ? t('They asked for {what}. Offer that much or less.', { what: plural(request.quantity, request.unit) })
      : listing && n > listing.quantity_available ? t('You have only {what} available.', { what: plural(listing.quantity_available, listing.unit) })
      : null,
    price: price.trim() === '' || !Number.isFinite(p) || p < 0 ? t('Enter a price.')
      : listing && p > Number(listing.price_per_unit) ? t('Offer your listed price ({price}) or less.', { price: formatRupees(listing.price_per_unit) })
      : null,
    pickupBy: !when ? t('Say when it will be ready for pickup.')
      : when <= new Date() ? t('Choose a time in the future.')
      : when > new Date(request.needed_by) ? t('The pickup time must be before they need it.')
      : null,
  };
  const bad = Object.values(errors).some(Boolean);
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (bad || !listing || !when) return;
    setBusy(true);
    setError(null);
    try {
      await offerToSupply({ requestId: request.id, listingId: listing.id, quantity: n, unitPrice: p, pickupBy: when.toISOString(), note: note.trim() });
      onSent(t('Offer sent to {shop}. Nothing is kept aside until they choose it and you accept the order.', { shop: buyerName }));
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('I can supply this')} onClose={onClose}>
      <p>
        {t('{shop} needs {what} by {when}.', { shop: buyerName, what: itemQty(request.item_name, request.quantity, request.unit), when: formatDateTime(request.needed_by) })}
      </p>
      {!fit.length ? (
        <div className="stack">
          <p className="note">
            {t('Offer one of your listed items sold by {unit} in {area}. You have none right now.', { unit: t(request.unit), area: areaName })}
          </p>
          <Link className="btn btn-primary btn-small" to="/list" onClick={onClose}>{t('List Extra Stock')}</Link>
        </div>
      ) : (
        <form className="form-grid" onSubmit={submit} noValidate>
          <Field label={t('Your item')} htmlFor="o-listing" error={show('listing')}>
            <select
              id="o-listing"
              data-autofocus
              value={listingId}
              onChange={(e) => {
                const l = fit.find((x) => x.id === e.target.value);
                setListingId(e.target.value);
                if (l) {
                  setPrice(String(l.price_per_unit));
                  setQty(String(Math.min(request.quantity, l.quantity_available)));
                }
              }}
            >
              {fit.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} ({plural(l.quantity_available, l.unit)}, {formatRupees(l.price_per_unit)} {t('per')} {t(l.unit)})
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('Quantity ({unit})', { unit: t(request.unit) })} htmlFor="o-qty" error={show('qty')}>
            <input id="o-qty" type="number" inputMode="numeric" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label={t('Price per {unit} (₹)', { unit: t(request.unit) })} htmlFor="o-price" error={show('price')} hint={t('Your listed price or less.')}>
            <input id="o-price" type="number" inputMode="decimal" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label={t('Ready for pickup by')} htmlFor="o-when" error={show('pickupBy')}>
            <input id="o-when" type="datetime-local" min={localInput(new Date())} max={localInput(new Date(request.needed_by))} value={pickupBy} onChange={(e) => setPickupBy(e.target.value)} />
          </Field>
          <Field label={t('Note (optional)')} htmlFor="o-note">
            <input id="o-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="span-all">
            {listing && !errors.qty && !errors.price && (
              <p className="hint">{t('Total for them: {total}, paid to you at pickup.', { total: formatRupees(n * p) })}</p>
            )}
            <p className="hint">{t('Sending an offer keeps nothing aside. If they choose it, you get a normal order to accept.')}</p>
            <ErrorNote>{error}</ErrorNote>
            <div className="actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('Sending…') : t('Send offer')}</button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
