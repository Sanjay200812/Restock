import { t } from '../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { ItemPhoto } from '../components/ItemPhoto';
import { makeListingPhoto, photoUrl, removeListingPhoto, saveListingPhoto, shrinkPhoto } from '../lib/photos';
import { archiveListing, createListing, getAreas, getCategories, getMyListings, getMyPastListings, updateListing, type ListingInput } from '../lib/api';
import { conditionLabels, formatRupees, friendlyError, itemQty, plural, priceError, quantityError, unitError } from '../lib/format';
import { UnitField } from '../components/UnitField';
import type { Area, Category, Condition, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, SuccessNote } from '../components/ui';

export default function ListStock({ shop }: { shop: Shop }) {
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const listings = useAsync(() => getMyListings(shop.id), [shop.id]);
  const past = useAsync(() => getMyPastListings(shop.id), [shop.id]);
  const [editing, setEditing] = useState<Listing | null>(null);
  // Relist: a past listing copied into a new draft. Nothing is listed until Save.
  const [draft, setDraft] = useState<Listing | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  // Listings whose AI picture is being made right now, and ones where it failed.
  const [making, setMaking] = useState<Set<string>>(new Set());
  const [makeFailed, setMakeFailed] = useState<Record<string, string>>({});

  async function makePicture(id: string) {
    setMaking((m) => new Set(m).add(id));
    setMakeFailed(({ [id]: _old, ...rest }) => rest);
    try {
      await makeListingPhoto(id);
    } catch (e) {
      setMakeFailed((f) => ({ ...f, [id]: friendlyError(e) }));
    } finally {
      setMaking((m) => {
        const next = new Set(m);
        next.delete(id);
        return next;
      });
      await listings.reload();
    }
  }

  async function remove(l: Listing) {
    if (!window.confirm(t('Remove “{item}” from StockLoop? Buyers will no longer see it.', { item: l.name }))) return;
    setRowError(null);
    try {
      await archiveListing(l.id);
      setMessage(`Removed ${l.name}.`);
      await Promise.all([listings.reload(), past.reload()]);
    } catch (e) {
      setRowError(friendlyError(e));
    }
  }

  if (areas.loading || categories.loading) return <Loading />;

  return (
    <section aria-labelledby="list-title">
      <h1 id="list-title">{t('List Extra Stock')}</h1>
      <p className="lead">
        {t('Have stock you can\'t use? List it so nearby shops can order it for pickup. Listing as')}{' '}<strong>{shop.name}</strong>.
      </p>
      <ErrorNote>{areas.error || categories.error}</ErrorNote>

      <ListingForm
        key={editing?.id ?? (draft ? 'draft-' + draft.id : 'new')}
        draft={draft}
        areas={areas.data ?? []}
        categories={categories.data ?? []}
        defaultAreaId={shop.area_id}
        editing={editing}
        onCancelEdit={() => {
          setEditing(null);
          setDraft(null);
        }}
        onSaved={async (msg, saved) => {
          setEditing(null);
          setDraft(null);
          setMessage(msg);
          await listings.reload();
          // No photo given for a new item: make one with AI now that it is posted.
          if (saved?.created && !saved.hasPhoto) void makePicture(saved.id);
        }}
      />

      <h2>{t('Your listings')}</h2>
      <SuccessNote>{message}</SuccessNote>
      <ErrorNote>{rowError || listings.error}</ErrorNote>
      {listings.loading ? (
        <Loading />
      ) : !listings.data?.length ? (
        <Empty title={t('You haven\'t listed anything yet.')}>
          <p>{t('Use the form above to list your first item.')}</p>
        </Empty>
      ) : (
        <ul className="item-list">
          {listings.data.map((l) => (
            <li key={l.id} className="card item my-listing" data-testid="my-listing">
              <div className="my-listing-photo">
                <ItemPhoto listing={l} />
                {making.has(l.id) ? (
                  <span className="small muted photo-status" role="status">{t('Making a picture…')}</span>
                ) : !l.photo_at ? (
                  <button type="button" className="link-btn small" onClick={() => void makePicture(l.id)}>{t('Make a picture')}</button>
                ) : l.photo_source === 'generated' ? (
                  <span className="small muted">{t('Picture made by AI')}</span>
                ) : null}
                {makeFailed[l.id] && <span className="small warn">{makeFailed[l.id]}</span>}
              </div>
              <div className="item-main">
                <h3>{l.name}</h3>
                <p className="muted">
                  {areas.data?.find((a) => a.id === l.area_id)?.name} · {t(conditionLabels[l.condition])} ·{' '}
                  {formatRupees(l.price_per_unit)}{' '}{t('per')}{' '}{t(l.unit)}
                </p>
                <dl className="facts">
                  <div><dt>{t('On hand')}</dt><dd>{plural(l.quantity_on_hand, l.unit)}</dd></div>
                  <div><dt>{t('Held for pickup')}</dt><dd>{plural(l.quantity_held, l.unit)}</dd></div>
                  <div><dt>{t('Available to order')}</dt><dd>{plural(l.quantity_available, l.unit)}</dd></div>
                  <div><dt>{t('Pickup window')}</dt><dd>{l.pickup_window}</dd></div>
                </dl>
              </div>
              <div className="item-actions">
                <button type="button" className="btn btn-secondary" onClick={() => { setEditing(l); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                  {t('Edit')}</button>
                <button type="button" className="btn btn-danger" onClick={() => remove(l)}>
                  {t('Remove')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {(past.data?.length ?? 0) > 0 && (
        <>
          <h2>{t('Past listings')}</h2>
          <p className="muted">{t('Items you removed. Relist copies one into the form above so you can check the stock, price and pickup time before saving.')}</p>
          <ul className="simple-list past-list">
            {past.data!.map((l) => (
              <li key={l.id} data-testid="past-listing">
                <span>
                  <strong>{l.name}</strong> · {formatRupees(l.price_per_unit)} {t('per')} {t(l.unit)} · {l.pickup_window}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-small"
                  onClick={() => {
                    setEditing(null);
                    setDraft(l);
                    setMessage(null);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                >
                  {t('Relist')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function ListingForm({
  areas,
  categories,
  defaultAreaId,
  editing,
  draft = null,
  onCancelEdit,
  onSaved,
}: {
  /** Relist: start a NEW listing from this past one (quantity left empty on purpose). */
  draft?: Listing | null;
  areas: Area[];
  categories: Category[];
  defaultAreaId: string;
  editing: Listing | null;
  onCancelEdit: () => void;
  onSaved: (msg: string, saved?: { id: string; created: boolean; hasPhoto: boolean }) => void | Promise<void>;
}) {
  const from = editing ?? draft;
  const [name, setName] = useState(from?.name ?? '');
  const [category, setCategory] = useState(from?.category ?? '');
  const [condition, setCondition] = useState<Condition | ''>(from?.condition ?? '');
  const [areaId, setAreaId] = useState(from?.area_id ?? defaultAreaId);
  const [quantity, setQuantity] = useState(editing ? String(editing.quantity_on_hand) : '');
  const [unit, setUnit] = useState(from?.unit ?? '');
  const [price, setPrice] = useState(from ? String(from.price_per_unit) : '');
  const [pickupWindow, setPickupWindow] = useState(from?.pickup_window ?? '');
  const [notes, setNotes] = useState(from?.notes ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const held = editing?.quantity_held ?? 0;
  // New listings need at least 1. When editing, 0 is allowed (sold out) but
  // never less than what is already held for pickup.
  const qtyErr = editing
    ? !/^\d+$/.test(quantity.trim())
      ? 'Enter a whole number, 0 or more.'
      : Number(quantity) < held
        ? t('You have {what} kept for pickup, so you need at least {n}.', { what: plural(held, editing.unit), n: held })
        : null
    : quantityError(quantity);
  const errors = {
    name: name.trim().length < 2 ? 'Enter the item name.' : null,
    category: !category ? 'Choose a category.' : null,
    condition: !condition ? 'Choose a condition.' : null,
    area: !areaId ? 'Choose an area.' : null,
    quantity: qtyErr,
    unit: editing && held > 0 && unit.trim() === editing.unit ? null : unitError(unit),
    price: priceError(price),
    pickupWindow: pickupWindow.trim().length < 2 ? 'Say when shops can pick up.' : null,
  };
  const hasErrors = Object.values(errors).some(Boolean);
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (hasErrors) return;
    setBusy(true);
    setError(null);
    const input: ListingInput = {
      name: name.trim(),
      category,
      condition: condition as Condition,
      areaId,
      quantity: Number(quantity),
      unit: unit.trim(),
      price: Number(price),
      pickupWindow: pickupWindow.trim(),
      notes: notes.trim(),
    };
    try {
      const id = editing ? editing.id : await createListing(input);
      if (editing) await updateListing(editing.id, input);
      let photoNote = '';
      if (photo) {
        try {
          await saveListingPhoto(id, await shrinkPhoto(photo), 'upload');
        } catch (e) {
          photoNote = ' ' + t('The photo was not saved: {why}', { why: friendlyError(e) });
        }
      } else if (removePhoto && editing?.photo_at) {
        await removeListingPhoto(id);
      }
      const done = editing ? t('Saved changes to {item}.', { item: input.name }) : `Listed ${itemQty(input.name, input.quantity, input.unit)}.`;
      await onSaved(done + photoNote, { id, created: !editing, hasPhoto: Boolean(photo) && !photoNote });
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form-grid" onSubmit={submit} noValidate aria-labelledby="listing-form-title">
      <h2 id="listing-form-title" className="span-all">
        {editing ? `Edit ${editing.name}` : draft ? t('Relist {item}', { item: draft.name }) : t('New listing')}
      </h2>
      {draft && !editing && (
        <p className="note span-all" data-testid="relist-note">
          {t('Copied from your past listing. Enter how many you have now, and check the price and pickup time. Nothing is listed until you press List item.')}
        </p>
      )}
      <Field label={t('Item name')} htmlFor="l-name" error={show('name')} hint={t('Put the pack size here, e.g. Chocolates (56 per pack).')}>
        <input id="l-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={t('e.g. Takeaway boxes')} />
      </Field>
      <Field label={t('Category')} htmlFor="l-category" error={show('category')}>
        <select id="l-category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('Choose…')}</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>{c.label}</option>
          ))}
        </select>
      </Field>
      <Field label={t('Condition')} htmlFor="l-condition" error={show('condition')}>
        <select id="l-condition" value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
          <option value="">{t('Choose…')}</option>
          {(Object.keys(conditionLabels) as Condition[]).map((c) => (
            <option key={c} value={c}>{t(conditionLabels[c])}</option>
          ))}
        </select>
      </Field>
      <Field label={t('Pickup area')} htmlFor="l-area" error={show('area')}>
        <select id="l-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">{t('Choose…')}</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </Field>
      <Field
        label={editing ? t('Quantity on hand') : t('Quantity')}
        htmlFor="l-qty"
        error={show('quantity')}
        hint={editing && held > 0 ? t('Includes {what} kept for pickup. It can’t go below that.', { what: plural(held, editing.unit) }) : t('Whole numbers only.')}
      >
        <input id="l-qty" type="number" inputMode="numeric" min={editing ? held : 1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field label={t('Unit')} htmlFor="l-unit" error={show('unit')} hint={editing && held > 0 ? t('Can\'t change while orders are open.') : t('Quantity and price are counted in this unit.')}>
        <UnitField id="l-unit" value={unit} onChange={setUnit} disabled={Boolean(editing && held > 0)} />
      </Field>
      <Field label={unit.trim() && !unitError(unit) ? t('Price per {unit} (₹)', { unit: t(unit.trim()) }) : t('Price per unit (₹)')} htmlFor="l-price" error={show('price')}>
        <input id="l-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 100" />
      </Field>
      <Field label={t('Pickup window')} htmlFor="l-window" error={show('pickupWindow')} hint={t('When buyers can collect, e.g. Mon–Sat, 10am–6pm')}>
        <input id="l-window" value={pickupWindow} onChange={(e) => setPickupWindow(e.target.value)} maxLength={120} />
      </Field>
      <Field label={t('Notes (optional)')} htmlFor="l-notes" hint={t('Pack size, brand, expiry, anything useful.')}>
        <textarea id="l-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} />
      </Field>
      <div className="span-all photo-field">
        <label htmlFor="l-photo" className="photo-label">{t('Photo (optional)')}</label>
        <div className="photo-row">
          <div className="photo-preview">
            {preview ? (
              <img src={preview} alt="" />
            ) : editing?.photo_at && !removePhoto ? (
              <img src={photoUrl(editing)!} alt="" />
            ) : (
              <span aria-hidden="true">📷</span>
            )}
          </div>
          <div className="photo-controls">
            <input
              ref={fileInput}
              id="l-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setPhotoError(f && f.size > 15_000_000 ? t('That photo is too large. Try a smaller one.') : null);
                setPhoto(f && f.size <= 15_000_000 ? f : null);
                setRemovePhoto(false);
              }}
            />
            {(photo || (editing?.photo_at && !removePhoto)) && (
              <button
                type="button"
                className="link-btn small"
                onClick={() => {
                  setPhoto(null);
                  if (fileInput.current) fileInput.current.value = '';
                  if (!photo) setRemovePhoto(true);
                }}
              >
                {t('Remove photo')}
              </button>
            )}
            <small className="muted">
              {editing ? t('Choose a new photo to replace it.') : t('No photo? StockLoop makes a picture of the item for you after you post it.')}
            </small>
            {photoError && <small className="warn">{photoError}</small>}
          </div>
        </div>
      </div>
      <div className="span-all">
        {submitted && hasErrors && <ErrorNote>{t('Please fix the highlighted fields.')}</ErrorNote>}
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          {(editing || draft) && (
            <button type="button" className="btn btn-secondary" onClick={onCancelEdit}>
              {t('Cancel edit')}</button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? t('Saving…') : editing ? t('Save changes') : t('List item')}
          </button>
        </div>
      </div>
    </form>
  );
}
