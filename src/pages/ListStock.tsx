import { useState } from 'react';
import { archiveListing, createListing, getAreas, getCategories, getMyListings, updateListing, type ListingInput } from '../lib/api';
import { conditionLabels, formatRupees, friendlyError, itemQty, plural, priceError, quantityError, unitError } from '../lib/format';
import { UnitField } from '../components/UnitField';
import type { Area, Category, Condition, Listing, Shop } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Field, Loading, SuccessNote } from '../components/ui';

export default function ListStock({ shop }: { shop: Shop }) {
  const areas = useAsync(getAreas, []);
  const categories = useAsync(getCategories, []);
  const listings = useAsync(() => getMyListings(shop.id), [shop.id]);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  async function remove(l: Listing) {
    if (!window.confirm(`Remove "${l.name}" from StockLoop? Buyers will no longer see it.`)) return;
    setRowError(null);
    try {
      await archiveListing(l.id);
      setMessage(`Removed ${l.name}.`);
      await listings.reload();
    } catch (e) {
      setRowError(friendlyError(e));
    }
  }

  if (areas.loading || categories.loading) return <Loading />;

  return (
    <section aria-labelledby="list-title">
      <h1 id="list-title">List Extra Stock</h1>
      <p className="lead">
        Have stock you can't use? List it so nearby shops can order it for pickup. Listing as <strong>{shop.name}</strong>.
      </p>
      <ErrorNote>{areas.error || categories.error}</ErrorNote>

      <ListingForm
        key={editing?.id ?? 'new'}
        areas={areas.data ?? []}
        categories={categories.data ?? []}
        defaultAreaId={shop.area_id}
        editing={editing}
        onCancelEdit={() => setEditing(null)}
        onSaved={async (msg) => {
          setEditing(null);
          setMessage(msg);
          await listings.reload();
        }}
      />

      <h2>Your listings</h2>
      <SuccessNote>{message}</SuccessNote>
      <ErrorNote>{rowError || listings.error}</ErrorNote>
      {listings.loading ? (
        <Loading />
      ) : !listings.data?.length ? (
        <Empty title="You haven't listed anything yet.">
          <p>Use the form above to list your first item.</p>
        </Empty>
      ) : (
        <ul className="item-list">
          {listings.data.map((l) => (
            <li key={l.id} className="card item">
              <div className="item-main">
                <h3>{l.name}</h3>
                <p className="muted">
                  {areas.data?.find((a) => a.id === l.area_id)?.name} · {conditionLabels[l.condition]} ·{' '}
                  {formatRupees(l.price_per_unit)} per {l.unit}
                </p>
                <dl className="facts">
                  <div><dt>On hand</dt><dd>{plural(l.quantity_on_hand, l.unit)}</dd></div>
                  <div><dt>Held for pickup</dt><dd>{plural(l.quantity_held, l.unit)}</dd></div>
                  <div><dt>Available to order</dt><dd>{plural(l.quantity_available, l.unit)}</dd></div>
                  <div><dt>Pickup window</dt><dd>{l.pickup_window}</dd></div>
                </dl>
              </div>
              <div className="item-actions">
                <button type="button" className="btn btn-secondary" onClick={() => { setEditing(l); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                  Edit
                </button>
                <button type="button" className="btn btn-danger" onClick={() => remove(l)}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ListingForm({
  areas,
  categories,
  defaultAreaId,
  editing,
  onCancelEdit,
  onSaved,
}: {
  areas: Area[];
  categories: Category[];
  defaultAreaId: string;
  editing: Listing | null;
  onCancelEdit: () => void;
  onSaved: (msg: string) => void | Promise<void>;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  const [category, setCategory] = useState(editing?.category ?? '');
  const [condition, setCondition] = useState<Condition | ''>(editing?.condition ?? '');
  const [areaId, setAreaId] = useState(editing?.area_id ?? defaultAreaId);
  const [quantity, setQuantity] = useState(editing ? String(editing.quantity_on_hand) : '');
  const [unit, setUnit] = useState(editing?.unit ?? '');
  const [price, setPrice] = useState(editing ? String(editing.price_per_unit) : '');
  const [pickupWindow, setPickupWindow] = useState(editing?.pickup_window ?? '');
  const [notes, setNotes] = useState(editing?.notes ?? '');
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
        ? `You have ${plural(held, editing.unit)} held for pickup, so you need at least ${held}.`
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
      if (editing) {
        await updateListing(editing.id, input);
        await onSaved(`Saved changes to ${input.name}.`);
      } else {
        await createListing(input);
        await onSaved(`Listed ${itemQty(input.name, input.quantity, input.unit)}.`);
      }
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card form-grid" onSubmit={submit} noValidate aria-labelledby="listing-form-title">
      <h2 id="listing-form-title" className="span-all">
        {editing ? `Edit ${editing.name}` : 'New listing'}
      </h2>
      <Field label="Item name" htmlFor="l-name" error={show('name')} hint="Put the pack size here, e.g. Chocolates (56 per pack).">
        <input id="l-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Takeaway boxes" />
      </Field>
      <Field label="Category" htmlFor="l-category" error={show('category')}>
        <select id="l-category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Choose…</option>
          {categories.map((c) => (
            <option key={c.slug} value={c.slug}>{c.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Condition" htmlFor="l-condition" error={show('condition')}>
        <select id="l-condition" value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
          <option value="">Choose…</option>
          {(Object.keys(conditionLabels) as Condition[]).map((c) => (
            <option key={c} value={c}>{conditionLabels[c]}</option>
          ))}
        </select>
      </Field>
      <Field label="Pickup area" htmlFor="l-area" error={show('area')}>
        <select id="l-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">Choose…</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </select>
      </Field>
      <Field
        label={editing ? 'Quantity on hand' : 'Quantity'}
        htmlFor="l-qty"
        error={show('quantity')}
        hint={editing && held > 0 ? `Includes ${plural(held, editing.unit)} held for pickup. It can't go below that.` : 'Whole numbers only.'}
      >
        <input id="l-qty" type="number" inputMode="numeric" min={editing ? held : 1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
      </Field>
      <Field label="Unit" htmlFor="l-unit" error={show('unit')} hint={editing && held > 0 ? "Can't change while orders are open." : 'Quantity and price are counted in this unit.'}>
        <UnitField id="l-unit" value={unit} onChange={setUnit} disabled={Boolean(editing && held > 0)} />
      </Field>
      <Field label={unit.trim() && !unitError(unit) ? `Price per ${unit.trim()} (₹)` : 'Price per unit (₹)'} htmlFor="l-price" error={show('price')}>
        <input id="l-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="e.g. 100" />
      </Field>
      <Field label="Pickup window" htmlFor="l-window" error={show('pickupWindow')} hint="When buyers can collect, e.g. Mon–Sat, 10am–6pm">
        <input id="l-window" value={pickupWindow} onChange={(e) => setPickupWindow(e.target.value)} maxLength={120} />
      </Field>
      <Field label="Notes (optional)" htmlFor="l-notes" hint="Pack size, brand, expiry, anything useful.">
        <textarea id="l-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={2} />
      </Field>
      <div className="span-all">
        {submitted && hasErrors && <ErrorNote>Please fix the highlighted fields.</ErrorNote>}
        <ErrorNote>{error}</ErrorNote>
        <div className="actions">
          {editing && (
            <button type="button" className="btn btn-secondary" onClick={onCancelEdit}>
              Cancel edit
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'List item'}
          </button>
        </div>
      </div>
    </form>
  );
}
