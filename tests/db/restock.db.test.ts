import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, ids, Session, TEST_DATABASE_URL, type TestDb } from './harness';

/**
 * Database rule tests. They run against a throwaway local PostgreSQL given in
 * TEST_DATABASE_URL (see README → "Running the database tests"). Without it
 * they are skipped, and the test run says so.
 */
const run = TEST_DATABASE_URL ? describe : describe.skip;
if (!TEST_DATABASE_URL) {
  console.warn('[restock] TEST_DATABASE_URL is not set: database rule tests are SKIPPED.');
}

run('StockLoop database rules', () => {
  let db: TestDb;
  let cafe: Session;
  let packaging: Session;
  let bakery: Session;
  let anon: Session;
  let outsider: Session;

  beforeAll(async () => {
    db = await createTestDb();
    cafe = await Session.open(db.dbUrl, ids.cafeUser);
    packaging = await Session.open(db.dbUrl, ids.packagingUser);
    bakery = await Session.open(db.dbUrl, ids.bakeryUser);
    anon = await Session.open(db.dbUrl, null);
    outsider = await Session.open(db.dbUrl, ids.outsiderUser);
  }, 60_000);

  afterAll(async () => {
    for (const s of [cafe, packaging, bakery, anon, outsider]) await s?.close();
    await db?.close();
  });

  // Reset stock and deals before each test so they don't depend on each other.
  beforeEach(async () => {
    await db.admin.query(`delete from public.deals; delete from public.stock_requests;`);
    await db.admin.query(`
      update public.listings set quantity_held = 0, status = 'active', price_per_unit = 100, unit = 'pack',
        quantity_on_hand = 20 where id = $1;
      `, [ids.boxes]);
    await db.admin.query(`update public.listings set quantity_held = 0, quantity_on_hand = 15, status = 'active' where id = $1`, [ids.straws]);
    await db.admin.query(`update public.listings set quantity_held = 0, quantity_on_hand = 30, status = 'active' where id = $1`, [ids.gunturCups]);
    await db.admin.query(`delete from public.listings where id not in ($1, $2, $3, $4)`, [ids.boxes, ids.gunturCups, ids.cakeBoxes, ids.straws]);
  });

  async function listing(id: string) {
    const { rows } = await db.admin.query(
      'select quantity_on_hand, quantity_held, quantity_available from public.listings where id = $1',
      [id],
    );
    return rows[0] as { quantity_on_hand: number; quantity_held: number; quantity_available: number };
  }

  function signup(over: Record<string, unknown> = {}) {
    return {
      p_full_name: 'Lakshmi Devi',
      p_phone: '9848012345',
      p_email: '',
      p_shop_name: 'Sattenapalli Stores',
      p_business_type: 'grocery',
      p_area_id: ids.guntur,
      p_pickup_address: 'Door 12, Station Road, Sattenapalli',
      p_shop_phone: '9848012345',
      p_gstin: '',
      p_accept_terms: true,
      ...over,
    };
  }

  async function deal(id: string) {
    const { rows } = await db.admin.query('select * from public.deals where id = $1', [id]);
    return rows[0];
  }

  describe('area and shop filtering', () => {
    it('shows only shops with active listings in the chosen area', async () => {
      const shopsIn = async (area: string) =>
        (
          await anon.query(
            `select distinct s.name from public.listings l join public.shops s on s.id = l.shop_id
              where l.area_id = $1 and l.status = 'active' and l.quantity_available > 0 order by 1`,
            [area],
          )
        ).rows.map((r) => r.name);

      expect(await shopsIn(ids.narasaraopet)).toEqual(['Mothadaka Cafe', 'Palnadu Packaging']);
      expect(await shopsIn(ids.guntur)).toEqual(['Brodipet Bake Supplies', 'Palnadu Packaging']);
    });

    it("shows only the selected shop's stock in the selected area", async () => {
      const { rows } = await anon.query(
        `select name from public.listings where shop_id = $1 and area_id = $2 and status = 'active'`,
        [ids.packaging, ids.narasaraopet],
      );
      expect(rows.map((r) => r.name)).toEqual(['Takeaway boxes']); // not the Guntur paper cups
    });

    it('gives every area a map position, includes Mothadaka, and marks no shop as demo by default', async () => {
      const { rows } = await anon.query('select name, latitude, longitude from public.areas order by name');
      expect(rows.map((r) => r.name)).toEqual(['Chilakaluripet', 'Guntur', 'Mothadaka', 'Narasaraopet']);
      for (const r of rows) {
        expect(r.latitude).toBeGreaterThan(15.5);
        expect(r.longitude).toBeGreaterThan(79.5);
      }
      const cats = await anon.query('select slug from public.categories order by sort_order limit 3');
      expect(cats.rows.map((r) => r.slug)).toEqual(['staples', 'oils', 'spices']);
      const demo = await anon.query('select count(*)::int as n from public.shops where is_demo');
      expect(demo.rows[0].n).toBe(0);
    });

    it('lets signed-out visitors browse listings but not deals or requests', async () => {
      const { rows } = await anon.query('select count(*)::int as n from public.listings');
      expect(rows[0].n).toBe(4);
      await expect(anon.query('select * from public.deals')).rejects.toThrow(/permission denied/);
      await expect(anon.query('select * from public.stock_requests')).rejects.toThrow(/permission denied/);
      await expect(anon.query('select * from public.shop_members')).rejects.toThrow(/permission denied/);
    });
  });

  describe('demo: full pickup', () => {
    it('order 8 packs for ₹800, accept, 12 remain, pickup, ₹800 in completed sales', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 8 });
      let d = await deal(dealId);
      expect(d.status).toBe('pending');
      expect(Number(d.total_price)).toBe(800);
      expect(Number(d.unit_price)).toBe(100);
      expect(d.buyer_shop_id).toBe(ids.cafe);
      expect(d.seller_shop_id).toBe(ids.packaging);
      // A pending order holds nothing.
      expect((await listing(ids.boxes)).quantity_available).toBe(20);

      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 20, quantity_held: 8, quantity_available: 12 });
      expect((await deal(dealId)).status).toBe('held');

      await packaging.rpc('mark_picked_up', { p_deal_id: dealId });
      // Pickup must not subtract a second time from what's available.
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 12, quantity_held: 0, quantity_available: 12 });
      d = await deal(dealId);
      expect(d.status).toBe('picked_up');

      expect(Number(await packaging.rpc('completed_sales_total'))).toBe(800);
      expect(Number(await cafe.rpc('completed_sales_total'))).toBe(0);

      // A picked-up deal cannot be cancelled or picked up again.
      await expect(cafe.rpc('cancel_deal', { p_deal_id: dealId })).rejects.toThrow(/already picked up/);
      await expect(packaging.rpc('mark_picked_up', { p_deal_id: dealId })).rejects.toThrow(/held for pickup/);
      expect((await listing(ids.boxes)).quantity_on_hand).toBe(12);
    });

    it('computes price from the database, not the browser', async () => {
      // There is no price parameter at all; and later price edits do not change a placed order.
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 3 });
      await db.admin.query('update public.listings set price_per_unit = 999 where id = $1', [ids.boxes]);
      expect(Number((await deal(dealId)).total_price)).toBe(300);
    });
  });

  describe('cancellation', () => {
    it('cancelling a held order restores stock exactly once', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 8 });
      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      expect((await listing(ids.boxes)).quantity_available).toBe(12);

      await cafe.rpc('cancel_deal', { p_deal_id: dealId });
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 20, quantity_held: 0, quantity_available: 20 });
      const d = await deal(dealId);
      expect(d.status).toBe('cancelled');
      expect(d.cancel_reason).toBe('cancelled_by_buyer');

      await expect(packaging.rpc('cancel_deal', { p_deal_id: dealId })).rejects.toThrow(/already cancelled/);
      expect((await listing(ids.boxes)).quantity_held).toBe(0);
    });

    it('two simultaneous cancels release stock only once', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 5 });
      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      const results = await Promise.allSettled([
        cafe.rpc('cancel_deal', { p_deal_id: dealId }),
        packaging.rpc('cancel_deal', { p_deal_id: dealId }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 20, quantity_held: 0, quantity_available: 20 });
    });

    it('seller can cancel a held order; cancelling a pending order changes no stock', async () => {
      const a = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 4 });
      await packaging.rpc('cancel_deal', { p_deal_id: a });
      expect((await deal(a)).cancel_reason).toBe('cancelled_by_seller');
      expect((await listing(ids.boxes)).quantity_held).toBe(0);
    });

    it('seller can decline a pending order but not a held one', async () => {
      const a = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 2 });
      await expect(cafe.rpc('decline_deal', { p_deal_id: a })).rejects.toThrow(/Only the seller/);
      await packaging.rpc('decline_deal', { p_deal_id: a });
      expect((await deal(a)).cancel_reason).toBe('declined');

      const b = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 2 });
      await packaging.rpc('accept_deal', { p_deal_id: b });
      await expect(packaging.rpc('decline_deal', { p_deal_id: b })).rejects.toThrow(/waiting for the seller/);
    });
  });

  describe('swaps', () => {
    it('holds both sides on accept and moves both on pickup', async () => {
      const dealId = await cafe.rpc<string>('offer_swap', {
        p_listing_id: ids.boxes, p_quantity: 2, p_offered_listing_id: ids.straws, p_offered_quantity: 5,
      });
      const d = await deal(dealId);
      expect(d.kind).toBe('swap');
      expect(Number(d.total_price)).toBe(0);

      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      expect((await listing(ids.boxes)).quantity_held).toBe(2);
      expect((await listing(ids.straws)).quantity_held).toBe(5);

      await packaging.rpc('mark_picked_up', { p_deal_id: dealId });
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 18, quantity_held: 0, quantity_available: 18 });
      expect(await listing(ids.straws)).toEqual({ quantity_on_hand: 10, quantity_held: 0, quantity_available: 10 });
      // Swaps are not sales.
      expect(Number(await packaging.rpc('completed_sales_total'))).toBe(0);
    });

    it('holds neither side if the offered stock ran out before acceptance', async () => {
      const dealId = await cafe.rpc<string>('offer_swap', {
        p_listing_id: ids.boxes, p_quantity: 2, p_offered_listing_id: ids.straws, p_offered_quantity: 10,
      });
      // The cafe sells most of its straws elsewhere in the meantime.
      await db.admin.query('update public.listings set quantity_on_hand = 3 where id = $1', [ids.straws]);
      await expect(packaging.rpc('accept_deal', { p_deal_id: dealId })).rejects.toThrow(/Not enough stock: Paper straws/);
      expect((await listing(ids.boxes)).quantity_held).toBe(0);
      expect((await listing(ids.straws)).quantity_held).toBe(0);
      expect((await deal(dealId)).status).toBe('pending');
    });

    it('cancelling a held swap releases both sides', async () => {
      const dealId = await cafe.rpc<string>('offer_swap', {
        p_listing_id: ids.boxes, p_quantity: 2, p_offered_listing_id: ids.straws, p_offered_quantity: 5,
      });
      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      await packaging.rpc('cancel_deal', { p_deal_id: dealId });
      expect((await listing(ids.boxes)).quantity_held).toBe(0);
      expect((await listing(ids.straws)).quantity_held).toBe(0);
    });

    it("cannot offer another shop's listing", async () => {
      await expect(
        cafe.rpc('offer_swap', {
          p_listing_id: ids.boxes, p_quantity: 1, p_offered_listing_id: ids.cakeBoxes, p_offered_quantity: 1,
        }),
      ).rejects.toThrow(/your own active listings/);
    });
  });

  describe('simultaneous acceptance', () => {
    it('two accepts racing for the same stock never oversell', async () => {
      // Two buyers each want 15 of the 20 packs.
      const a = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 15 });
      const b = await bakery.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 15 });
      const packaging2 = await Session.open(db.dbUrl, ids.packagingUser);
      try {
        const results = await Promise.allSettled([
          packaging.rpc('accept_deal', { p_deal_id: a }),
          packaging2.rpc('accept_deal', { p_deal_id: b }),
        ]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
        expect(String(rejected.reason)).toMatch(/Not enough stock/);
        expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 20, quantity_held: 15, quantity_available: 5 });
      } finally {
        await packaging2.close();
      }
    });

    it('accepting the same deal twice at once holds it once', async () => {
      const a = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 6 });
      const packaging2 = await Session.open(db.dbUrl, ids.packagingUser);
      try {
        const results = await Promise.allSettled([
          packaging.rpc('accept_deal', { p_deal_id: a }),
          packaging2.rpc('accept_deal', { p_deal_id: a }),
        ]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect((await listing(ids.boxes)).quantity_held).toBe(6);
      } finally {
        await packaging2.close();
      }
    });

    it('many concurrent accepts on one listing stay within stock', async () => {
      const dealIds: string[] = [];
      for (let i = 0; i < 6; i++) {
        dealIds.push(await (i % 2 ? cafe : bakery).rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 7 }));
      }
      const sessions = await Promise.all(dealIds.map(() => Session.open(db.dbUrl, ids.packagingUser)));
      try {
        const results = await Promise.allSettled(dealIds.map((id, i) => sessions[i].rpc('accept_deal', { p_deal_id: id })));
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2); // 2 × 7 = 14 ≤ 20 < 21
        expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 20, quantity_held: 14, quantity_available: 6 });
      } finally {
        await Promise.all(sessions.map((s) => s.close()));
      }
    });
  });

  describe('invalid input', () => {
    it.each([0, -3])('rejects quantity %s', async (q) => {
      await expect(cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: q })).rejects.toThrow(/whole number greater than 0/);
    });

    it('rejects fractional and non-numeric quantities', async () => {
      await expect(cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: '2.5' })).rejects.toThrow(/integer/);
      await expect(cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 'ten' })).rejects.toThrow(/integer/);
      await expect(cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: null })).rejects.toThrow(/whole number/);
    });

    it('rejects ordering more than is available', async () => {
      await expect(cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 21 })).rejects.toThrow(/Only 20 pack available/);
    });

    it('does not let a shop order its own listing', async () => {
      await expect(packaging.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 1 })).rejects.toThrow(/own shop/);
    });

    it('validates listing fields', async () => {
      const base = {
        p_name: 'Foil rolls', p_category: 'packaging', p_condition: 'new', p_area_id: ids.narasaraopet,
        p_quantity: 5, p_unit: 'roll', p_price: 50, p_pickup_window: 'Weekdays 10–5', p_notes: null,
      };
      await expect(cafe.rpc('create_listing', { ...base, p_price: -1 })).rejects.toThrow(/Price/);
      await expect(cafe.rpc('create_listing', { ...base, p_price: 1.234 })).rejects.toThrow(/Price/);
      await expect(cafe.rpc('create_listing', { ...base, p_quantity: 0 })).rejects.toThrow(/whole number/);
      await expect(cafe.rpc('create_listing', { ...base, p_category: 'weapons' })).rejects.toThrow(/category/);
      const id = await cafe.rpc<string>('create_listing', base);
      const { rows } = await db.admin.query('select shop_id from public.listings where id = $1', [id]);
      expect(rows[0].shop_id).toBe(ids.cafe); // shop comes from the login, not from input
    });
  });

  describe('editing listings', () => {
    it('cannot reduce stock below what is held for pickup', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 8 });
      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      const edit = {
        p_listing_id: ids.boxes, p_name: 'Takeaway boxes', p_category: 'packaging', p_condition: 'new',
        p_area_id: ids.narasaraopet, p_unit: 'pack', p_price: 120, p_pickup_window: 'Mon–Sat, 10am–6pm', p_notes: null,
      };
      await expect(packaging.rpc('update_listing', { ...edit, p_quantity: 7 })).rejects.toThrow(/8 pack held for pickup/);
      await expect(packaging.rpc('update_listing', { ...edit, p_quantity: 20, p_unit: 'box' })).rejects.toThrow(/unit/);
      await packaging.rpc('update_listing', { ...edit, p_quantity: 8 });
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 8, quantity_held: 8, quantity_available: 0 });
      // The held deal keeps its original price.
      expect(Number((await deal(dealId)).total_price)).toBe(800);
      await packaging.rpc('mark_picked_up', { p_deal_id: dealId });
      expect(await listing(ids.boxes)).toEqual({ quantity_on_hand: 0, quantity_held: 0, quantity_available: 0 });
    });

    it("cannot archive a listing with open deals, or edit another shop's listing", async () => {
      await cafe.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 1 });
      await expect(packaging.rpc('archive_listing', { p_listing_id: ids.boxes })).rejects.toThrow(/open deals/);
      await expect(cafe.rpc('archive_listing', { p_listing_id: ids.boxes })).rejects.toThrow(/not found in your shop/);
    });
  });

  describe('access between shops', () => {
    it('only the buyer and seller shops can see a deal', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 1 });
      const seen = async (s: Session) => (await s.query('select id from public.deals where id = $1', [dealId])).rowCount;
      expect(await seen(cafe)).toBe(1);
      expect(await seen(packaging)).toBe(1);
      expect(await seen(bakery)).toBe(0);
      expect(await seen(outsider)).toBe(0);
    });

    it('a third shop cannot accept, cancel or pick up someone else’s deal', async () => {
      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 1 });
      await expect(bakery.rpc('accept_deal', { p_deal_id: dealId })).rejects.toThrow(/Deal not found/);
      await expect(bakery.rpc('cancel_deal', { p_deal_id: dealId })).rejects.toThrow(/Deal not found/);
      await expect(cafe.rpc('accept_deal', { p_deal_id: dealId })).rejects.toThrow(/Only the seller/);
      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      await expect(cafe.rpc('mark_picked_up', { p_deal_id: dealId })).rejects.toThrow(/Only the seller/);
      await expect(bakery.rpc('mark_picked_up', { p_deal_id: dealId })).rejects.toThrow(/Deal not found/);
    });

    it('blocks direct table writes from the browser roles', async () => {
      await expect(cafe.query('update public.listings set quantity_held = 0 where id = $1', [ids.boxes])).rejects.toThrow(/permission denied/);
      await expect(cafe.query(`insert into public.shop_members (shop_id, user_id) values ($1, $2)`, [ids.packaging, ids.cafeUser])).rejects.toThrow(/permission denied/);
      await expect(cafe.query(`update public.deals set status = 'picked_up'`)).rejects.toThrow(/permission denied/);
      await expect(anon.query(`delete from public.listings`)).rejects.toThrow(/permission denied/);
    });

    it('signed-out users and users without a shop cannot write', async () => {
      await expect(anon.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 1 })).rejects.toThrow(/permission denied/);
      await expect(outsider.rpc('place_order', { p_listing_id: ids.boxes, p_quantity: 1 })).rejects.toThrow(/Set up your shop/);
      await expect(cafe.rpc('_require_shop')).rejects.toThrow(/permission denied/);
    });

    it('a user sees only their own membership and can only join one shop', async () => {
      const { rows } = await cafe.query('select shop_id from public.shop_members');
      expect(rows).toEqual([{ shop_id: ids.cafe }]);
      await expect(cafe.rpc('complete_signup', signup({ p_shop_name: 'Second Shop' }))).rejects.toThrow(/already belong/);
    });

    it('the old create_shop function is gone; sign-up goes through complete_signup', async () => {
      await expect(outsider.rpc('create_shop', { p_name: 'X Shop', p_area_id: ids.guntur })).rejects.toThrow(/does not exist/);
      await expect(anon.rpc('complete_signup', signup())).rejects.toThrow(/permission denied/);
    });
  });

  describe('Sign-up details', () => {
    let n = 0;
    async function newUser() {
      const id = `c0000000-0000-4000-8000-0000000001${String(++n).padStart(2, '0')}`;
      await db.admin.query(`insert into auth.users (id, email) values ($1, $2) on conflict do nothing`, [id, `new${n}@test.local`]);
      return Session.open(db.dbUrl, id);
    }

    it('rejects missing or invalid details', async () => {
      const s = await newUser();
      try {
        await expect(s.rpc('complete_signup', signup({ p_full_name: ' ' }))).rejects.toThrow(/full name/);
        await expect(s.rpc('complete_signup', signup({ p_phone: '12345' }))).rejects.toThrow(/mobile number/);
        await expect(s.rpc('complete_signup', signup({ p_phone: '5848012345' }))).rejects.toThrow(/mobile number/);
        await expect(s.rpc('complete_signup', signup({ p_business_type: 'casino' }))).rejects.toThrow(/type of business/);
        await expect(s.rpc('complete_signup', signup({ p_area_id: ids.cafe }))).rejects.toThrow(/valid area/);
        await expect(s.rpc('complete_signup', signup({ p_pickup_address: 'short' }))).rejects.toThrow(/full shop address/);
        await expect(s.rpc('complete_signup', signup({ p_shop_phone: '000' }))).rejects.toThrow(/shop phone/);
        await expect(s.rpc('complete_signup', signup({ p_gstin: 'NOTAGSTIN' }))).rejects.toThrow(/GSTIN/);
        await expect(s.rpc('complete_signup', signup({ p_accept_terms: false }))).rejects.toThrow(/agree/);
        await expect(s.rpc('complete_signup', signup({ p_shop_name: 'palnadu  PACKAGING' }))).rejects.toThrow(/already exists/);
        // Nothing was half-saved.
        expect((await s.query('select * from public.profiles')).rowCount).toBe(0);
        expect(await s.rpc('current_shop_id')).toBeNull();
      } finally {
        await s.close();
      }
    });

    it('saves profile, shop, contact and membership together, and normalizes phone and GSTIN', async () => {
      const s = await newUser();
      try {
        const shopId = await s.rpc<string>('complete_signup', signup({
          p_phone: '098480 12345', p_shop_phone: '', p_gstin: ' 37abcde1234f1z5 ',
        }));
        expect(await s.rpc('current_shop_id')).toBe(shopId);
        const profile = (await s.query('select full_name, phone, email from public.profiles')).rows;
        // The email comes from the signed-in account, not from the form.
        expect(profile).toEqual([{ full_name: 'Lakshmi Devi', phone: '+919848012345', email: expect.stringMatching(/^new\d+@test\.local$/) }]);
        const contact = (await s.query('select pickup_address, phone, gstin from public.shop_contacts where shop_id = $1', [shopId])).rows[0];
        expect(contact).toEqual({ pickup_address: 'Door 12, Station Road, Sattenapalli', phone: '+919848012345', gstin: '37ABCDE1234F1Z5' });
        const shop = (await anon.query('select name, business_type from public.shops where id = $1', [shopId])).rows[0];
        expect(shop).toEqual({ name: 'Sattenapalli Stores', business_type: 'grocery' });
        // Browser roles cannot write these tables directly.
        await expect(s.query(`update public.shop_contacts set phone = '+919999999999'`)).rejects.toThrow(/permission denied/);
        await expect(s.query(`update public.profiles set full_name = 'X'`)).rejects.toThrow(/permission denied/);
      } finally {
        await s.close();
      }
    });

    it('mobile sign-in: the verified number is used and an email is required', async () => {
      const id = 'c0000000-0000-4000-8000-0000000002a1';
      await db.admin.query(`insert into auth.users (id, email, phone) values ($1, null, '919000012345') on conflict do nothing`, [id]);
      const s = await Session.open(db.dbUrl, id);
      try {
        await expect(s.rpc('complete_signup', signup({ p_shop_name: 'Phone Shop', p_email: '' }))).rejects.toThrow(/email address/);
        await expect(s.rpc('complete_signup', signup({ p_shop_name: 'Phone Shop', p_email: 'not-an-email' }))).rejects.toThrow(/email address/);
        // A different number typed in the form is ignored: the SMS-verified one wins.
        await s.rpc('complete_signup', signup({ p_shop_name: 'Phone Shop', p_email: ' Owner@Phone.Example ', p_phone: '9848000000', p_shop_phone: '' }));
        const { rows } = await s.query('select phone, email from public.profiles');
        expect(rows).toEqual([{ phone: '+919000012345', email: 'owner@phone.example' }]);
        const contact = (await s.query('select phone from public.shop_contacts')).rows;
        expect(contact).toEqual([{ phone: '+919000012345' }]);
      } finally {
        await s.close();
      }
    });

    it('email or Google sign-in still requires a mobile number', async () => {
      const id = 'c0000000-0000-4000-8000-0000000002a2';
      await db.admin.query(`insert into auth.users (id, email) values ($1, 'mail-only@test.local') on conflict do nothing`, [id]);
      const s = await Session.open(db.dbUrl, id);
      try {
        await expect(s.rpc('complete_signup', signup({ p_shop_name: 'Mail Shop', p_phone: '' }))).rejects.toThrow(/mobile number/);
      } finally {
        await s.close();
      }
    });

    it('refuses a second account with an email or mobile number that is already used', async () => {
      const first = 'c0000000-0000-4000-8000-0000000002b1';
      const second = 'c0000000-0000-4000-8000-0000000002b2';
      await db.admin.query(`insert into auth.users (id, email) values ($1, 'first@test.local'), ($2, 'second@test.local') on conflict do nothing`, [first, second]);
      const a = await Session.open(db.dbUrl, first);
      const b = await Session.open(db.dbUrl, second);
      try {
        await a.rpc('complete_signup', signup({ p_shop_name: 'First Shop', p_phone: '9700011111', p_shop_phone: '' }));
        await expect(b.rpc('complete_signup', signup({ p_shop_name: 'Second Shop', p_phone: '97000 11111', p_shop_phone: '' })))
          .rejects.toThrow(/mobile number already exists/);
        // A number that is verified on someone else's login counts too.
        await db.admin.query(`update auth.users set phone = '919700022222' where id = $1`, [first]);
        await expect(b.rpc('complete_signup', signup({ p_shop_name: 'Second Shop', p_phone: '9700022222', p_shop_phone: '' })))
          .rejects.toThrow(/mobile number already exists/);
        await b.rpc('complete_signup', signup({ p_shop_name: 'Second Shop', p_phone: '9700033333', p_shop_phone: '' }));
        expect(await b.rpc('current_shop_id')).not.toBeNull();
      } finally {
        await a.close();
        await b.close();
      }
    });

    it('account_status says whether an email or mobile has an account, and how it signs in', async () => {
      await db.admin.query(`
        insert into auth.users (id, email, phone, encrypted_password) values
          ('c0000000-0000-4000-8000-0000000002c1', 'pw-user@test.local', '919700044444', 'hash'),
          ('c0000000-0000-4000-8000-0000000002c2', 'google-user@test.local', null, null),
          ('c0000000-0000-4000-8000-0000000002c3', null, null, null)
        on conflict do nothing`);
      await db.admin.query(`
        insert into public.profiles (user_id, full_name, phone, email, terms_accepted_at) values
          ('c0000000-0000-4000-8000-0000000002c3', 'Old Phone User', '+919700055555', 'old-phone@test.local', now())
        on conflict do nothing`);
      const status = (q: { p_email?: string | null; p_phone?: string | null }) =>
        anon.rpc<string>('account_status', { p_email: q.p_email ?? null, p_phone: q.p_phone ?? null });
      // Signed-out visitors can ask (the sign-in page needs it) ...
      expect(await status({ p_email: ' PW-User@Test.Local ' })).toBe('password');
      expect(await status({ p_email: 'google-user@test.local' })).toBe('google');
      expect(await status({ p_email: 'old-phone@test.local' })).toBe('mobile');
      expect(await status({ p_email: 'nobody@test.local' })).toBe('none');
      expect(await status({ p_email: 'not-an-email' })).toBe('invalid');
      expect(await status({ p_phone: '97000 44444' })).toBe('verified');
      expect(await status({ p_phone: '+91 97000 55555' })).toBe('unverified');
      expect(await status({ p_phone: '9700066666' })).toBe('none');
      expect(await status({ p_phone: '12345' })).toBe('invalid');
      expect(await status({})).toBe('invalid');
      // ... but it only ever returns one of these words, never account details.
      await expect(anon.query('select * from auth.users')).rejects.toThrow(/permission denied/);
    });

    it('keeps profiles private and shows pickup contacts only to open deal partners', async () => {
      // Profiles: only your own.
      await db.admin.query(
        `insert into public.profiles (user_id, full_name, phone, terms_accepted_at) values ($1, 'Cafe Owner', '+919000000011', now())
         on conflict do nothing`, [ids.cafeUser]);
      expect((await packaging.query('select * from public.profiles')).rowCount).toBe(0);
      expect((await anon.query('select * from public.profiles').catch(() => ({ rowCount: -1 }))).rowCount).toBe(-1);

      const contactOf = async (s: Session, shop: string) =>
        (await s.query('select phone from public.shop_contacts where shop_id = $1', [shop])).rowCount;
      expect(await contactOf(cafe, ids.cafe)).toBe(1); // own shop
      expect(await contactOf(cafe, ids.packaging)).toBe(0); // no deal yet
      await expect(anon.query('select * from public.shop_contacts')).rejects.toThrow(/permission denied/);

      const dealId = await cafe.rpc<string>('place_order', { p_listing_id: ids.boxes, p_quantity: 2 });
      expect(await contactOf(cafe, ids.packaging)).toBe(1); // waiting: both sides see each other
      expect(await contactOf(packaging, ids.cafe)).toBe(1);
      expect(await contactOf(bakery, ids.cafe)).toBe(0); // not part of the deal

      await packaging.rpc('accept_deal', { p_deal_id: dealId });
      expect(await contactOf(cafe, ids.packaging)).toBe(1); // held
      await packaging.rpc('mark_picked_up', { p_deal_id: dealId });
      expect(await contactOf(cafe, ids.packaging)).toBe(0); // finished: hidden again
    });
  });

  describe('Ask for Stock matching', () => {
    it('matches other shops by normalized name, category, unit, area and enough stock', async () => {
      const needed = new Date(Date.now() + 86_400_000).toISOString();
      const req = await cafe.rpc<string>('create_stock_request', {
        p_item_name: '  TAKEAWAY   Boxes ', p_category: 'packaging', p_area_id: ids.narasaraopet,
        p_quantity: 10, p_unit: 'Pack', p_needed_by: needed,
      });
      const match = async () => (await cafe.query('select id from public.matching_listings($1)', [req])).rows.map((r) => r.id);
      expect(await match()).toEqual([ids.boxes]);

      // Not enough available stock → no match.
      const big = await cafe.rpc<string>('create_stock_request', {
        p_item_name: 'Takeaway boxes', p_category: 'packaging', p_area_id: ids.narasaraopet,
        p_quantity: 25, p_unit: 'pack', p_needed_by: needed,
      });
      expect((await cafe.query('select id from public.matching_listings($1)', [big])).rowCount).toBe(0);

      // Different area → no match.
      const guntur = await cafe.rpc<string>('create_stock_request', {
        p_item_name: 'Takeaway boxes', p_category: 'packaging', p_area_id: ids.guntur,
        p_quantity: 1, p_unit: 'pack', p_needed_by: needed,
      });
      expect((await cafe.query('select id from public.matching_listings($1)', [guntur])).rowCount).toBe(0);

      // A shop's own listings never match its own request.
      const own = await packaging.rpc<string>('create_stock_request', {
        p_item_name: 'Takeaway boxes', p_category: 'packaging', p_area_id: ids.narasaraopet,
        p_quantity: 1, p_unit: 'pack', p_needed_by: needed,
      });
      expect((await packaging.query('select id from public.matching_listings($1)', [own])).rowCount).toBe(0);
    });
  });
});
