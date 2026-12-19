import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, ids, Session, TEST_DATABASE_URL, type TestDb } from './harness';

/**
 * Shortage requests → supply offers → one order → pickup, and collect-by holds.
 * Runs on a throwaway local PostgreSQL (TEST_DATABASE_URL); skipped without it.
 */
const run = TEST_DATABASE_URL ? describe : describe.skip;

const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

run('supply offers and collect-by holds', () => {
  let db: TestDb;
  let cafe: Session; // buyer: asks for takeaway boxes
  let cafe2: Session; // the same buyer in a second tab
  let packaging: Session; // seller: has takeaway boxes
  let bakery: Session; // another shop
  let anon: Session;
  let outsider: Session;

  beforeAll(async () => {
    db = await createTestDb();
    cafe = await Session.open(db.dbUrl, ids.cafeUser);
    cafe2 = await Session.open(db.dbUrl, ids.cafeUser);
    packaging = await Session.open(db.dbUrl, ids.packagingUser);
    bakery = await Session.open(db.dbUrl, ids.bakeryUser);
    anon = await Session.open(db.dbUrl, null);
    outsider = await Session.open(db.dbUrl, ids.outsiderUser);
  }, 60_000);

  afterAll(async () => {
    for (const s of [cafe, cafe2, packaging, bakery, anon, outsider]) await s?.close();
    await db?.close();
  });

  beforeEach(async () => {
    await db.admin.query('delete from public.supply_offers; delete from public.deals; delete from public.stock_requests;');
    await db.admin.query(
      `update public.listings set quantity_held = 0, quantity_on_hand = 20, status = 'active', price_per_unit = 90, unit = 'pack'
        where id = $1`,
      [ids.boxes],
    );
  });

  async function stock() {
    const { rows } = await db.admin.query('select quantity_on_hand, quantity_held, quantity_available from public.listings where id = $1', [ids.boxes]);
    return rows[0] as { quantity_on_hand: number; quantity_held: number; quantity_available: number };
  }

  async function ask(qty = 8, neededBy = hours(48)) {
    return cafe.rpc<string>('create_stock_request', {
      p_item_name: 'Takeaway boxes',
      p_category: 'packaging',
      p_area_id: ids.narasaraopet,
      p_quantity: qty,
      p_unit: 'pack',
      p_needed_by: neededBy,
    });
  }

  function offer(requestId: string, over: Record<string, unknown> = {}, who = packaging) {
    return who.rpc<string>('offer_to_supply', {
      p_request_id: requestId,
      p_listing_id: ids.boxes,
      p_quantity: 8,
      p_unit_price: 85,
      p_pickup_by: hours(24),
      p_note: null,
      ...over,
    });
  }

  async function code(dealId: string) {
    const { rows } = await db.admin.query('select code from public.deal_pickup_codes where deal_id = $1', [dealId]);
    return rows[0]?.code as string;
  }

  it('request → offer → order → pickup, with no stock held until the seller accepts', async () => {
    const req = await ask();
    const offerId = await offer(req);
    expect(await stock()).toMatchObject({ quantity_held: 0, quantity_available: 20 }); // an offer holds nothing

    const dealId = await cafe.rpc<string>('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 });
    const { rows: [deal] } = await db.admin.query('select * from public.deals where id = $1', [dealId]);
    expect(deal).toMatchObject({ kind: 'order', status: 'pending', quantity: 8, buyer_shop_id: ids.cafe, seller_shop_id: ids.packaging });
    expect(Number(deal.unit_price)).toBe(85);
    expect(Number(deal.total_price)).toBe(680);
    const { rows: [r] } = await db.admin.query('select status from public.stock_requests where id = $1', [req]);
    expect(r.status).toBe('closed');
    expect(await stock()).toMatchObject({ quantity_held: 0 });

    // The usual order flow from here: the seller accepts, which holds the stock and sets collect-by.
    await packaging.rpc('accept_deal', { p_deal_id: dealId });
    expect(await stock()).toMatchObject({ quantity_held: 8, quantity_available: 12 });
    const { rows: [held] } = await db.admin.query('select collect_by, accepted_at from public.deals where id = $1', [dealId]);
    const hrs = (new Date(held.collect_by).getTime() - new Date(held.accepted_at).getTime()) / 3600_000;
    expect(Math.round(hrs)).toBe(24);

    await packaging.rpc('mark_picked_up', { p_deal_id: dealId, p_code: await code(dealId) });
    expect(await stock()).toEqual({ quantity_on_hand: 12, quantity_held: 0, quantity_available: 12 });
  });

  it('choosing twice, or in two tabs at once, makes exactly one order', async () => {
    const req = await ask();
    const offerId = await offer(req);
    const results = await Promise.allSettled([
      cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 }),
      cafe2.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 }),
    ]);
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(String(failed.reason)).toMatch(/already chose this offer/);
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 })).rejects.toThrow(/already chose/);
    const { rows } = await db.admin.query('select count(*)::int as n from public.deals');
    expect(rows[0].n).toBe(1);
  });

  it('choosing one offer closes the others', async () => {
    await db.admin.query(
      `insert into public.listings (id, shop_id, area_id, name, category, condition, unit, price_per_unit, quantity_on_hand, pickup_window)
       values ('1b000000-0000-4000-8000-0000000000b1', $1, $2, 'Takeaway boxes', 'packaging', 'new', 'pack', 95, 10, 'Any day')
       on conflict (id) do update set status = 'active', quantity_on_hand = 10, quantity_held = 0, area_id = $2`,
      [ids.bakery, ids.narasaraopet],
    );
    const req = await ask();
    const a = await offer(req);
    const b = await offer(req, { p_listing_id: '1b000000-0000-4000-8000-0000000000b1', p_unit_price: 95 }, bakery);
    await cafe.rpc('choose_supply_offer', { p_offer_id: a, p_unit_price: 85 });
    const { rows } = await db.admin.query('select id, status from public.supply_offers order by status');
    expect(Object.fromEntries(rows.map((x) => [x.id, x.status]))).toEqual({ [a]: 'chosen', [b]: 'not_chosen' });
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: b, p_unit_price: 95 })).rejects.toThrow(/no longer open/);
  });

  it('stale stock or a changed price stops the order, and nothing is created', async () => {
    const req = await ask();
    const offerId = await offer(req);
    await db.admin.query('update public.listings set quantity_on_hand = 5 where id = $1', [ids.boxes]);
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 })).rejects.toThrow(/Only 5 pack left now/);

    await db.admin.query('update public.listings set quantity_on_hand = 20, price_per_unit = 80 where id = $1', [ids.boxes]);
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 })).rejects.toThrow(/price is now 80/);
    const { rows } = await db.admin.query('select count(*)::int as n from public.deals');
    expect(rows[0].n).toBe(0);
    const { rows: [r] } = await db.admin.query('select status from public.stock_requests where id = $1', [req]);
    expect(r.status).toBe('open');

    // With the new (lower) price the buyer can go ahead.
    const dealId = await cafe.rpc<string>('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 80 });
    const { rows: [deal] } = await db.admin.query('select total_price from public.deals where id = $1', [dealId]);
    expect(Number(deal.total_price)).toBe(640);
  });

  it('a pickup time that no longer fits the deadline stops the order', async () => {
    const req = await ask(8, hours(48));
    await expect(offer(req, { p_pickup_by: hours(72) })).rejects.toThrow(/before they need it/);
    const offerId = await offer(req, { p_pickup_by: hours(24) });
    await db.admin.query(`update public.supply_offers set pickup_by = now() - interval '1 minute' where id = $1`, [offerId]);
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 })).rejects.toThrow(/no longer fits/);
  });

  it('offer rules: not your own request, same unit, listed price or less, enough stock, one at a time', async () => {
    const req = await ask();
    await expect(cafe.rpc('offer_to_supply', {
      p_request_id: req, p_listing_id: ids.straws, p_quantity: 1, p_unit_price: 1, p_pickup_by: hours(24), p_note: null,
    })).rejects.toThrow(/your own request/);
    await expect(offer(req, { p_unit_price: 91 })).rejects.toThrow(/listed price/);
    await expect(offer(req, { p_quantity: 9 })).rejects.toThrow(/Offer that much or less/);
    await db.admin.query(`update public.listings set unit = 'piece' where id = $1`, [ids.boxes]);
    await expect(offer(req)).rejects.toThrow(/sold by piece/);
    await db.admin.query(`update public.listings set unit = 'pack', quantity_on_hand = 3 where id = $1`, [ids.boxes]);
    await expect(offer(req)).rejects.toThrow(/only 3 pack available/);
    await db.admin.query(`update public.listings set quantity_on_hand = 20 where id = $1`, [ids.boxes]);
    await offer(req);
    await expect(offer(req)).rejects.toThrow(/already sent an offer/);
    await expect(offer(req, {}, outsider)).rejects.toThrow(/Set up your shop/);
  });

  it('only the two shops can see an offer; the seller can withdraw it', async () => {
    const req = await ask();
    const offerId = await offer(req);
    expect((await cafe.query('select id from public.supply_offers')).rows).toHaveLength(1);
    expect((await packaging.query('select id from public.supply_offers')).rows).toHaveLength(1);
    expect((await bakery.query('select id from public.supply_offers')).rows).toHaveLength(0);
    await expect(anon.query('select id from public.supply_offers')).rejects.toThrow(/permission denied/);
    await expect(cafe.query('update public.supply_offers set unit_price = 1')).rejects.toThrow(/permission denied/);
    await expect(bakery.rpc('withdraw_supply_offer', { p_offer_id: offerId })).rejects.toThrow(/no longer open/);
    await packaging.rpc('withdraw_supply_offer', { p_offer_id: offerId });
    await expect(cafe.rpc('choose_supply_offer', { p_offer_id: offerId, p_unit_price: 85 })).rejects.toThrow(/no longer open/);
  });

  async function heldOrder(qty = 4) {
    const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: qty, p_note: null });
    await packaging.rpc('accept_deal', { p_deal_id: dealId });
    return dealId;
  }
  const overdue = (dealId: string) =>
    db.admin.query(`update public.deals set collect_by = now() - interval '1 minute' where id = $1`, [dealId]);

  it('an expired hold is released once, and can then not be picked up or cancelled', async () => {
    const dealId = await heldOrder(4);
    expect(await stock()).toMatchObject({ quantity_held: 4 });
    expect(await cafe.rpc<number>('expire_overdue_holds')).toBe(0); // not due yet
    await overdue(dealId);
    expect(await cafe.rpc<number>('expire_overdue_holds')).toBe(1);
    expect(await stock()).toEqual({ quantity_on_hand: 20, quantity_held: 0, quantity_available: 20 });
    expect(await packaging.rpc<number>('expire_overdue_holds')).toBe(0); // second run: nothing to release
    expect(await stock()).toMatchObject({ quantity_held: 0 });
    const { rows: [d] } = await db.admin.query('select status, cancel_reason from public.deals where id = $1', [dealId]);
    expect(d).toEqual({ status: 'cancelled', cancel_reason: 'expired' });
    await expect(packaging.rpc('mark_picked_up', { p_deal_id: dealId, p_code: await code(dealId) })).rejects.toThrow(/Only deals held/);
    await expect(cafe.rpc('cancel_deal', { p_deal_id: dealId })).rejects.toThrow(/already cancelled/);
    expect(await stock()).toMatchObject({ quantity_on_hand: 20, quantity_held: 0 });
  });

  it('pickup or cancel before expiry: expiry later changes nothing (no double deduct or release)', async () => {
    const picked = await heldOrder(4);
    await packaging.rpc('mark_picked_up', { p_deal_id: picked, p_code: await code(picked) });
    const cancelled = await heldOrder(3);
    await cafe.rpc('cancel_deal', { p_deal_id: cancelled });
    await overdue(picked);
    await overdue(cancelled);
    expect(await cafe.rpc<number>('expire_overdue_holds')).toBe(0);
    expect(await stock()).toEqual({ quantity_on_hand: 16, quantity_held: 0, quantity_available: 16 });
  });

  it('expiry racing a pickup: only one of them wins', async () => {
    const dealId = await heldOrder(4);
    await overdue(dealId);
    const pin = await code(dealId);
    await Promise.allSettled([
      packaging.rpc('mark_picked_up', { p_deal_id: dealId, p_code: pin }),
      bakery.rpc('expire_overdue_holds'),
    ]);
    const s = await stock();
    const { rows: [d] } = await db.admin.query('select status from public.deals where id = $1', [dealId]);
    if (d.status === 'picked_up') expect(s).toEqual({ quantity_on_hand: 16, quantity_held: 0, quantity_available: 16 });
    else expect(s).toEqual({ quantity_on_hand: 20, quantity_held: 0, quantity_available: 20 });
  });

  it('the buyer asks for more time and the seller agrees', async () => {
    const dealId = await heldOrder(2);
    const later = hours(48);
    await expect(cafe.rpc('extend_collect_by', { p_deal_id: dealId, p_until: later })).rejects.toThrow(/Only the seller/);
    await expect(packaging.rpc('ask_more_time', { p_deal_id: dealId, p_until: later })).rejects.toThrow(/Only the buyer/);
    await expect(cafe.rpc('ask_more_time', { p_deal_id: dealId, p_until: hours(24 * 9) })).rejects.toThrow(/within 7 days/);
    await cafe.rpc('ask_more_time', { p_deal_id: dealId, p_until: later });
    const { rows: [asked] } = await db.admin.query('select more_time_asked from public.deals where id = $1', [dealId]);
    await packaging.rpc('extend_collect_by', { p_deal_id: dealId, p_until: asked.more_time_asked });
    const { rows: [d] } = await db.admin.query('select collect_by, more_time_asked from public.deals where id = $1', [dealId]);
    expect(new Date(d.collect_by).toISOString()).toBe(new Date(asked.more_time_asked).toISOString());
    expect(d.more_time_asked).toBeNull();
    expect(await cafe.rpc<number>('expire_overdue_holds')).toBe(0);
  });
});
