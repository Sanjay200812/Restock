import { t } from '../lib/i18n';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { askMoreTime, dealAction, expireOverdueHolds, extendCollectBy, getContacts, getMyDeals, getPickupCode, markPickedUp, type DealAction } from '../lib/api';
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
  const asked = params.get('tab') as Tab;
  // An unknown tab in the address opens the first one instead of breaking the page.
  const tab: Tab = (['incoming', 'outgoing', 'ready', 'past'] as Tab[]).includes(asked) ? asked : 'incoming';
  // Holds past their collect-by time are released first, so the lists are up to date.
  const deals = useAsync(async () => {
    await expireOverdueHolds();
    return getMyDeals();
  }, [shop.id]);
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
    if (confirmText && !window.confirm(t(confirmText))) return;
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
  // Reminder: held deals that must be collected within 6 hours.
  const dueSoon = groups.ready.filter((d) => d.collect_by && hoursLeft(d.collect_by) <= 6);

  async function changeTime(d: Deal, kind: 'ask' | 'extend', until: string, doneText: string) {
    setBusyId(d.id);
    setError(null);
    setMessage(null);
    try {
      if (kind === 'ask') await askMoreTime(d.id, until);
      else await extendCollectBy(d.id, until);
      setMessage(doneText);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusyId(null);
      await deals.reload();
    }
  }

  return (
    <section aria-labelledby="deals-title">
      <h1 id="deals-title">{t('My Deals')}</h1>
      <p className="lead">
        {t('Orders and swaps for')}{' '}<strong>{shop.name}</strong>{t('. Each deal goes: Waiting for Seller → Held for Pickup → Picked Up.')}</p>

      <div className="summary">
        <div className="summary-box">
          <span className="summary-label">{t('Completed sales')}</span>
          <span className="summary-value" data-testid="completed-sales">{formatRupees(groups.completedSalesTotal)}</span>
          <span className="summary-sub">{plural(groups.completedSales.length, 'order')}{' '}{t('picked up and paid at pickup')}</span>
        </div>
        <div className="summary-box">
          <span className="summary-label">{t('Pending (not sales yet)')}</span>
          <span className="summary-value">{groups.incoming.length + groups.outgoing.length + groups.ready.length}</span>
          <span className="summary-sub">{t('orders and swaps still open')}</span>
        </div>
      </div>

      {dueSoon.length > 0 && (
        <p className="note note-warn" role="status" data-testid="collect-reminder">
          <strong>{t('Reminder:')}</strong>{' '}
          {t('{n} held for pickup must be collected within 6 hours, or the kept stock is released.', { n: plural(dueSoon.length, 'deal') })}{' '}
          {tab !== 'ready' && (
            <button type="button" className="link-btn" onClick={() => setParams({ tab: 'ready' })}>{t('See them')}</button>
          )}
        </p>
      )}

      <div className="tabs" role="tablist" aria-label={t('Deal lists')}>
        {tabs.map((x) => (
          <button
            key={x}
            type="button"
            role="tab"
            id={`tab-${x}`}
            aria-selected={tab === x}
            aria-controls="deals-panel"
            className={`tab${tab === x ? ' tab-active' : ''}`}
            onClick={() => setParams({ tab: x })}
          >
            {t(tabLabels[x])} <span className="count">({groups[x].length})</span>
            {x === 'incoming' && groups.incoming.length > 0 && <span className="sr-only">{' '}{t('— needs your action')}</span>}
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
                <h2>{t('Completed sales')}</h2>
                <ul className="item-list">
                  {groups.completedSales.map((d) => (
                    <DealCard key={d.id} deal={d} myShopId={shop.id} busy={busyId === d.id} act={act} changeTime={changeTime} contacts={contacts.data ?? {}} />
                  ))}
                </ul>
                {list.length > groups.completedSales.length && <h2>{t('Other past deals')}</h2>}
              </>
            )}
            <ul className="item-list">
              {(tab === 'past' ? list.filter((d) => !groups.completedSales.includes(d)) : list).map((d) => (
                <DealCard key={d.id} deal={d} myShopId={shop.id} busy={busyId === d.id} act={act} changeTime={changeTime} contacts={contacts.data ?? {}} />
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
        <Empty title={t('No orders waiting for you.')}>
          <p>{t('When another shop orders your stock, it shows up here for you to accept or decline.')}</p>
        </Empty>
      );
    case 'outgoing':
      return (
        <Empty title={t('You haven\'t sent any orders that are waiting.')}>
          <p>
            <Link to="/">{t('Find stock')}</Link>{' '}{t('from nearby shops and order it for pickup.')}</p>
        </Empty>
      );
    case 'ready':
      return <Empty title={t('Nothing is held for pickup right now.')} />;
    case 'past':
      return <Empty title={t('No finished or cancelled deals yet.')} />;
  }
}

function DealCard({
  deal: d,
  myShopId,
  busy,
  act,
  changeTime,
  contacts,
}: {
  deal: Deal;
  myShopId: string;
  busy: boolean;
  changeTime: (d: Deal, kind: 'ask' | 'extend', until: string, doneText: string) => Promise<void>;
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
          {d.kind === 'swap' ? t('Swap: ') : ''}
          {d.item_name}
        </h3>
        <StatusBadge status={d.status} />
      </div>
      <p className="muted">
        {role === 'seller' ? t('{shop} → your shop', { shop: buyer }) : t('Your shop → {shop}', { shop: seller })} · {d.kind === 'swap' ? t('Swap') : t('Order')}{' '}{t('placed')}{' '}
        {formatDateTime(d.created_at)}
      </p>
      <StatusSteps status={d.status} />
      <dl className="facts">
        <div>
          <dt>{t('Item')}</dt>
          <dd>{d.item_name}</dd>
        </div>
        <div>
          <dt>{t('Quantity')}</dt>
          <dd data-testid="deal-qty">
            <strong>{plural(d.quantity, d.unit)}</strong>
          </dd>
        </div>
        {d.kind === 'order' ? (
          <>
            <div>
              <dt>{t('Price')}</dt>
              <dd>{formatRupees(d.unit_price)}{' '}{t('per')}{' '}{t(d.unit)}</dd>
            </div>
            <div>
              <dt>{t('Total (paid at pickup)')}</dt>
              <dd>
                <strong>{formatRupees(d.total_price)}</strong>
              </dd>
            </div>
          </>
        ) : (
          <div>
            <dt>{role === 'seller' ? `In exchange, ${buyer} gives` : t('In exchange, you give')}</dt>
            <dd>
              <strong>{plural(d.offered_quantity ?? 0, d.offered_unit ?? '')}</strong>{' '}{t('of')}{' '}{d.offered_item_name}{' '}{t('(no money)')}</dd>
          </div>
        )}
        <div>
          <dt>{t('Pickup at')}</dt>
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
          <dt>{role === 'seller' ? t('Buyer') : t('Seller')}</dt>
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
            <dt>{t('Note from buyer')}</dt>
            <dd>{d.buyer_note}</dd>
          </div>
        )}
        {d.status === 'held' && d.collect_by && (
          <div>
            <dt>{t('Collect by')}</dt>
            <dd data-testid="collect-by">
              <strong>{formatDateTime(d.collect_by)}</strong>
              <CollectLeft until={d.collect_by} />
            </dd>
          </div>
        )}
        {d.status === 'cancelled' && (
          <div>
            <dt>{t('Why')}</dt>
            <dd>{t(cancelReasonLabel(d.cancel_reason))}</dd>
          </div>
        )}
      </dl>
      <p className={`next next-${step.actor}`} data-testid="next-step">
        <span aria-hidden="true">{step.actor === 'you' ? '👉 ' : step.actor === 'other' ? '⏳ ' : ''}</span>
        <strong>{step.actor === 'you' ? t('Next: you. ') : step.actor === 'other' ? `Next: ${other}. ` : ''}</strong>
        {t(step.text)}
      </p>
      {d.status === 'held' && role === 'buyer' && <BuyerPickupCode dealId={d.id} />}
      {d.status === 'held' && d.collect_by && (
        <MoreTime
          deal={d}
          role={role}
          buyer={buyer}
          busy={busy}
          onAsk={(until) => changeTime(d, 'ask', until, t('Asked {shop} for more time.', { shop: seller }))}
          onExtend={(until) => changeTime(d, 'extend', until, t('Collect-by time changed.'))}
        />
      )}
      <div className="actions">
        {d.status === 'pending' && role === 'seller' && (
          <>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => act(d, 'accept_deal', null, t('Accepted. {what} is now kept for {shop}.', { what, shop: buyer }))}
            >
              {t('Accept and hold stock')}</button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => act(d, 'decline_deal', `Decline ${buyer}'s ${d.kind} for ${what}?`, 'Declined.')}
            >
              {t('Decline')}</button>
          </>
        )}
        {d.status === 'held' && role === 'seller' && (
          <PickupCodeForm
            busy={busy}
            onSubmit={(code) =>
              act(
                d,
                'mark_picked_up',
                d.kind === 'order' ? t('Confirm {shop} has collected {what} and paid {total}?', { shop: buyer, what, total: formatRupees(d.total_price) }) : t('Confirm {shop} has collected {what}?', { shop: buyer, what }),
                'Marked as picked up.',
                code,
              )
            }
          />
        )}
        {d.status === 'picked_up' && d.kind === 'order' && role === 'buyer' && (
          <Link
            className="btn btn-secondary"
            to={'/?' + new URLSearchParams({ area: d.area_id, shop: d.seller_shop_id, buy: d.listing_id, n: String(d.quantity) }).toString()}
          >
            {t('Buy again')}
          </Link>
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
                t(d.kind === 'swap' ? 'Cancel this swap?' : 'Cancel this order?') + (d.status === 'held' ? ' ' + t('The kept stock will be released.') : ''),
                'Cancelled.',
              )
            }
          >
            {t('Cancel')}{' '}{d.kind}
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
      <span>{t('Pickup code')}</span>
      <strong>{code.data}</strong>
      <small>{t('Tell this code to the seller when you collect. It is also in your order email.')}</small>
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
      <label htmlFor="pickup-code-input">{t('Buyer\'s pickup code')}</label>
      <div className="pickup-form-row">
        <input
          id="pickup-code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{4}"
          maxLength={4}
          placeholder={t('4 digits')}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !ok}>
          {t('Mark picked up')}</button>
      </div>
    </form>
  );
}

const hoursLeft = (iso: string) => (new Date(iso).getTime() - Date.now()) / 3600_000;

/** "5 hours left", in warning colours when close. */
function CollectLeft({ until }: { until: string }) {
  const h = hoursLeft(until);
  if (h <= 0) return <span className="warn small"> · {t('Time is up. The kept stock will be released.')}</span>;
  const text = h < 1 ? t('less than 1 hour left') : h < 48 ? t('{n} hours left', { n: Math.floor(h) }) : t('{n} days left', { n: Math.floor(h / 24) });
  return <span className={h <= 6 ? 'warn small' : 'muted small'}> · {text}</span>;
}

/** A datetime-local value for a Date, in local time. */
function localInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * More time to collect. The buyer asks; the seller agrees (or sets a new time
 * agreed on the phone). At most 7 days ahead.
 */
function MoreTime({
  deal: d,
  role,
  buyer,
  busy,
  onAsk,
  onExtend,
}: {
  deal: Deal;
  role: ReturnType<typeof roleIn>;
  buyer: string;
  busy: boolean;
  onAsk: (until: string) => void;
  onExtend: (until: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(() => localInput(new Date(new Date(d.collect_by!).getTime() + 24 * 3600_000)));
  const max = localInput(new Date(Date.now() + 7 * 24 * 3600_000));
  const id = `more-time-${d.id}`;
  const valid = Boolean(value) && new Date(value) > new Date() && new Date(value) <= new Date(Date.now() + 7 * 24 * 3600_000);

  if (role === 'seller' && d.more_time_asked) {
    return (
      <div className="more-time" data-testid="more-time-asked">
        <p>{t('{shop} asks to collect by {when}.', { shop: buyer, when: formatDateTime(d.more_time_asked) })}</p>
        <button type="button" className="btn btn-primary btn-small" disabled={busy} onClick={() => onExtend(new Date(d.more_time_asked!).toISOString())}>
          {t('Agree')}
        </button>
      </div>
    );
  }
  if (role === 'buyer' && d.more_time_asked) {
    return <p className="muted small more-time">{t('You asked for more time, until {when}. Waiting for the seller.', { when: formatDateTime(d.more_time_asked) })}</p>;
  }
  if (!open) {
    return (
      <button type="button" className="link-btn more-time" onClick={() => setOpen(true)}>
        {role === 'seller' ? t('Change collect-by time') : t('Ask for more time')}
      </button>
    );
  }
  return (
    <form
      className="more-time pickup-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) (role === 'seller' ? onExtend : onAsk)(new Date(value).toISOString());
      }}
    >
      <label htmlFor={id}>{role === 'seller' ? t('New collect-by time') : t('Collect by (new time)')}</label>
      <div className="pickup-form-row">
        <input id={id} type="datetime-local" value={value} min={localInput(new Date())} max={max} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" className="btn btn-secondary" disabled={busy || !valid}>
          {role === 'seller' ? t('Save') : t('Ask seller')}
        </button>
      </div>
    </form>
  );
}
