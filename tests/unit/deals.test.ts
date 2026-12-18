import { describe, expect, it } from 'vitest';
import { groupDeals } from '../../src/lib/deals';
import type { Deal } from '../../src/lib/types';

let n = 0;
function mk(p: Partial<Deal>): Deal {
  n += 1;
  return {
    id: `d${n}`, kind: 'order', status: 'pending', buyer_shop_id: 'cafe', seller_shop_id: 'pack', listing_id: 'l',
    quantity: 1, item_name: 'Boxes', unit: 'pack', unit_price: 100, total_price: 100, pickup_window: 'x', area_id: 'a',
    offered_listing_id: null, offered_quantity: null, offered_item_name: null, offered_unit: null, buyer_note: null,
    cancel_reason: null, created_at: '', accepted_at: null, picked_up_at: null, cancelled_at: null, ...p,
  };
}

describe('groupDeals', () => {
  const deals = [
    mk({ status: 'pending' }), // cafe → pack
    mk({ status: 'pending', buyer_shop_id: 'pack', seller_shop_id: 'cafe' }),
    mk({ status: 'held' }),
    mk({ status: 'picked_up', total_price: 800 }),
    mk({ status: 'picked_up', kind: 'swap', total_price: 0 }),
    mk({ status: 'cancelled' }),
    mk({ status: 'picked_up', buyer_shop_id: 'x', seller_shop_id: 'y', total_price: 999 }), // not ours
  ];

  it('separates the four tabs from the seller side', () => {
    const g = groupDeals(deals, 'pack');
    expect(g.incoming.map((d) => d.id)).toEqual(['d1']);
    expect(g.outgoing.map((d) => d.id)).toEqual(['d2']);
    expect(g.ready.map((d) => d.id)).toEqual(['d3']);
    expect(g.past.map((d) => d.id)).toEqual(['d4', 'd5', 'd6']);
  });

  it('counts only picked-up orders sold by my shop as completed sales', () => {
    expect(groupDeals(deals, 'pack').completedSalesTotal).toBe(800);
    expect(groupDeals(deals, 'pack').completedSales.map((d) => d.id)).toEqual(['d4']);
    expect(groupDeals(deals, 'cafe').completedSalesTotal).toBe(0);
  });
});
