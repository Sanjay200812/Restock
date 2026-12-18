import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { dealAction, getContacts, getMyDeals, getPickupCode, markPickedUp, type DealAction } from '../lib/api';
import { groupDeals } from '../lib/deals';
import { cancelReasonLabel, formatDateTime, formatMobile, formatRupees, friendlyError, itemQty, nextStep, plural, roleIn } from '../lib/format';
import type { Deal, Shop, ShopContact } from '../lib/types';
import { useAsync } from '../lib/useAsync';
import { Empty, ErrorNote, Loading, StatusBadge, StatusSteps, SuccessNote } from '../components/ui';

type Tab = 'incoming' | 'outgoing' | 'ready' | 'past';
type Action = DealAction;

const tabLabels: Record<Tab, string> = {
  incoming: 'Orders to Your Shop',
  outgoing: 'Orders You Sent',
  ready: 'Ready for Pickup',
  past: 'Past Deals',
};

export default function MyDeals({ shop }: { shop: Shop }) {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'incoming';
  const deals = useAsync(getMyDeals, [shop.id]);
  // Pickup address and phone of the other shop, for deals that are still open.
  const partnerIds = [
    ...new Set(
      (deals.data ?? [])
        .filter((d) => d.status === 'pending' || d.status === 'held')
        .map((d) => (d.buyer_shop_id === shop.id ? d.seller_shop_id : d.buyer_shop_id)),
    ),
  ].sort();
  const contacts = useAsync(() => getContacts(partnerIds), [partnerIds.join(',')]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const groups = groupDeals(deals.data ?? [], shop.id);
  const tabs: Tab[] = ['incoming', 'outgoing', 'ready', 'past'];

  async function act(d: Deal, action: Action, confirmText: string | null, doneText: string, code = '') {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusyId(d.id);
    setError(null);
    setMessage(null);
    try {
      if (action === 'mark_picked_up') await markPickedUp(d.id, code);
      else await dealAction(action, d.id);
      setMessage(doneText);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
      await deals.reload();
    }
  }

  const list = groups[tab];

  return (
    <section aria-labelledby="deals-title">
      <h1 id="deals-title">My Deals</h1>
      <p className="lead">
        Orders and swaps for <strong>{shop.name}</strong>. Each deal goes: Waiting for Seller → Held for Pickup → Picked Up.
      </p>

      <div className="summary">
        <div className="summary-box">
          <span className="summary-label">Completed sales</span>
          <span className="summary-value" data-testid="completed-sales">{formatRupees(groups.completedSalesTotal)}</span>
          <span className="summary-sub">{plural(groups.completedSales.length, 'order')} picked up and paid at pickup</span>
        </div>
        <div className="summary-box">
          <span className="summary-label">Pending (not sales yet)</span>
          <span className="summary-value">{groups.incoming.length + groups.outgoing.length + groups.ready.length}</span>
          <span className="summary-sub">orders and swaps still open</span>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Deal lists">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-selected={tab === t}
            aria-controls="deals-panel"
            className={`tab${tab === t ? ' tab-active' : ''}`}
            onClick={() => setParams({ tab: t })}
          >
            {tabLabels[t]} <span className="count">({groups[t].length})</span>
            {t === 'incoming' && groups.incoming.length > 0 && <span className="sr-only"> — needs your action</span>}
          </button>
        ))}
      </div>

      <div id="deals-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        <SuccessNote>{message}</SuccessNote>
        <ErrorNote>{error || deals.error}</ErrorNote>
        {deals.loading && !deals.data ? (
          <Loading />
        ) : list.length === 0 ? (
          <EmptyTab tab={tab} />
        ) : (
          <>
            {tab === 'past' && groups.completedSales.length > 0 && (
              <>
                <h2>Completed sales</h2>
                <ul className="item-list">
                  {groups.completedSales.map((d) => (
                    <DealCard key={d.id} deal={d} myShopId={shop.id} busy={busyId === d.id} act={act} contacts={contacts.data ?? {}} />
                  ))}
                </ul>
                {list.length > groups.completedSales.length && <h2>Other past deals</h2>}
              </>
            )}
            <ul className="item-list">
              {(tab === 'past' ? list.filter((d) => !groups.completedSales.includes(d)) : list).map((d) => (
                <DealCard key={d.id} deal={d} myShopId={shop.id} busy={busyId === d.id} act={act} contacts={contacts.data ?? {}} />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function EmptyTab({ tab }: { tab: Tab }) {
  switch (tab) {
    case 'incoming':
      return (
        <Empty title="No orders waiting for you.">
          <p>When another shop orders your stock, it shows up here for you to accept or decline.</p>
        </Empty>
      );
    case 'outgoing':
      return (
        <Empty title="You haven't sent any orders that are waiting.">
          <p>
            <Link to="/">Find stock</Link> from nearby shops and order it for pickup.
          </p>
        </Empty>
      );
    case 'ready':
      return <Empty title="Nothing is held for pickup right now." />;
    case 'past':
      return <Empty title="No finished or cancelled deals yet." />;
  }
}

function DealCard({
  deal: d,
  myShopId,
  busy,
  act,
  contacts,
}: {
  deal: Deal;
  myShopId: string;
  busy: boolean;
  contacts: Record<string, ShopContact>;
  act: (d: Deal, action: Action, confirmText: string | null, doneText: string, code?: string) => Promise<void>;
}) {
  const role = roleIn(d, myShopId);
  const buyer = d.buyer?.name ?? 'Buyer';
  const seller = d.seller?.name ?? 'Seller';
  const step = nextStep(d, myShopId, { buyer, seller });
  const other = role === 'seller' ? buyer : seller;
  const what = itemQty(d.item_name, d.quantity, d.unit);
  const open = d.status === 'pending' || d.status === 'held';
  const sellerContact = open && role !== 'seller' ? contacts[d.seller_shop_id] : undefined;
  const otherContact = open ? contacts[role === 'seller' ? d.buyer_shop_id : d.seller_shop_id] : undefined;

  return (
    <li className="card deal" data-testid="deal">
      <div className="row-between">
        <h3>
          {d.kind === 'swap' ? 'Swap: ' : ''}
          {d.item_name}
        </h3>
        <StatusBadge status={d.status} />
      </div>
      <p className="muted">
        {role === 'seller' ? `${buyer} → your shop` : `Your shop → ${seller}`} · {d.kind === 'swap' ? 'Swap' : 'Order'} placed{' '}
        {formatDateTime(d.created_at)}
      </p>
      <StatusSteps status={d.status} />
      <dl className="facts">
        <div>
          <dt>Item</dt>
          <dd>{d.item_name}</dd>
        </div>
        <div>
          <dt>Quantity</dt>
          <dd data-testid="deal-qty">
            <strong>{plural(d.quantity, d.unit)}</strong>
          </dd>
        </div>
        {d.kind === 'order' ? (
          <>
            <div>
              <dt>Price</dt>
              <dd>{formatRupees(d.unit_price)} per {d.unit}</dd>
            </div>
            <div>
              <dt>Total (paid at pickup)</dt>
              <dd>
                <strong>{formatRupees(d.total_price)}</strong>
              </dd>
            </div>
          </>
        ) : (
          <div>
            <dt>{role === 'seller' ? `In exchange, ${buyer} gives` : 'In exchange, you give'}</dt>
            <dd>
              <strong>{plural(d.offered_quantity ?? 0, d.offered_unit ?? '')}</strong> of {d.offered_item_name} (no money)
            </dd>
          </div>
        )}
        <div>
          <dt>Pickup at</dt>
          <dd>
            {seller} · {d.pickup_window}
            {sellerContact && (
              <>
                <br />
                {sellerContact.pickup_address}
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>{role === 'seller' ? 'Buyer' : 'Seller'}</dt>
          <dd className="contact">
            {other}
            {otherContact && (
              <>
                {' · '}
                <a href={`tel:${otherContact.phone}`}>{formatMobile(otherContact.phone)}</a>
              </>
            )}
          </dd>
        </div>
        {d.buyer_note && (
          <div>
            <dt>Note from buyer</dt>
            <dd>{d.buyer_note}</dd>
          </div>
        )}
        {d.status === 'cancelled' && (
          <div>
            <dt>Why</dt>
            <dd>{cancelReasonLabel(d.cancel_reason)}</dd>
          </div>
        )}
      </dl>
      <p className={`next next-${step.actor}`} data-testid="next-step">
        <span aria-hidden="true">{step.actor === 'you' ? '👉 ' : step.actor === 'other' ? '⏳ ' : ''}</span>
        <strong>{step.actor === 'you' ? 'Next: you. ' : step.actor === 'other' ? `Next: ${other}. ` : ''}</strong>
        {step.text}
      </p>
      {d.status === 'held' && role === 'buyer' && <BuyerPickupCode dealId={d.id} />}
      <div className="actions">
        {d.status === 'pending' && role === 'seller' && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => act(d, 'accept_deal', null, `Accepted. ${what} is now held for ${buyer}.`)}
            >
              Accept and hold stock
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => act(d, 'decline_deal', `Decline ${buyer}'s ${d.kind} for ${what}?`, 'Declined.')}
            >
              Decline
            </button>
          </>
        )}
        {d.status === 'held' && role === 'seller' && (
          <PickupCodeForm
            busy={busy}
            onSubmit={(code) =>
              act(
                d,
                'mark_picked_up',
                `Confirm ${buyer} has collected ${what}${d.kind === 'order' ? ` and paid ${formatRupees(d.total_price)}` : ''}?`,
                'Marked as picked up.',
                code,
              )
            }
          />
        )}
        {(d.status === 'pending' || d.status === 'held') && !(d.status === 'pending' && role === 'seller') && (
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={() =>
              act(
                d,
                'cancel_deal',
                `Cancel this ${d.kind}?${d.status === 'held' ? ' The held stock will be released.' : ''}`,
                'Cancelled.',
              )
            }
          >
            Cancel {d.kind}
          </button>
        )}
      </div>
    </li>
  );
}

/** The buyer's 4-digit code, shown on a held deal. The seller enters it at pickup. */
function BuyerPickupCode({ dealId }: { dealId: string }) {
  const code = useAsync(() => getPickupCode(dealId), [dealId]);
  if (code.loading || !code.data) return null;
  return (
    <div className="pickup-code" data-testid="pickup-code">
      <span>Pickup code</span>
      <strong>{code.data}</strong>
      <small>Tell this code to the seller when you collect. It is also in your order email.</small>
    </div>
  );
}

function PickupCodeForm({ busy, onSubmit }: { busy: boolean; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState('');
  const ok = /^[0-9]{4}$/.test(code);
  return (
    <form
      className="pickup-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSubmit(code);
      }}
    >
      <label htmlFor="pickup-code-input">Buyer's pickup code</label>
      <div className="pickup-form-row">
        <input
          id="pickup-code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{4}"
          maxLength={4}
          placeholder="4 digits"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !ok}>
          Mark picked up
        </button>
      </div>
    </form>
  );
}
