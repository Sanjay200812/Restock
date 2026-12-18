import type { Deal } from './types';

export interface DealGroups {
  /** Pending orders/swaps where my shop is the seller: I need to accept or decline. */
  incoming: Deal[];
  /** Pending orders/swaps my shop sent: waiting for the seller. */
  outgoing: Deal[];
  /** Accepted and held, either side. */
  ready: Deal[];
  /** Picked up or cancelled. */
  past: Deal[];
  /** Picked-up orders my shop sold (money received at pickup). Swaps are not sales. */
  completedSales: Deal[];
  completedSalesTotal: number;
}

export function groupDeals(deals: Deal[], myShopId: string): DealGroups {
  const mine = deals.filter((d) => d.buyer_shop_id === myShopId || d.seller_shop_id === myShopId);
  const completedSales = mine.filter((d) => d.status === 'picked_up' && d.kind === 'order' && d.seller_shop_id === myShopId);
  return {
    incoming: mine.filter((d) => d.status === 'pending' && d.seller_shop_id === myShopId),
    outgoing: mine.filter((d) => d.status === 'pending' && d.buyer_shop_id === myShopId),
    ready: mine.filter((d) => d.status === 'held'),
    past: mine.filter((d) => d.status === 'picked_up' || d.status === 'cancelled'),
    completedSales,
    completedSalesTotal: completedSales.reduce((sum, d) => sum + Number(d.total_price), 0),
  };
}
