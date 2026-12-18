import { describe, expect, it } from 'vitest';
import { buildMails, type DealInfo } from '../../api/deal-email';

const deal = (over: Partial<DealInfo> = {}): DealInfo => ({
  deal_id: 'b0000000-0000-4000-8000-000000000001',
  kind: 'order',
  status: 'pending',
  cancel_reason: null,
  item_name: 'Bath soap',
  quantity: 2,
  unit: 'pack',
  total_price: 180,
  offered_item_name: null,
  offered_quantity: null,
  offered_unit: null,
  buyer_shop: 'Spideyy',
  buyer_email: 'buyer@shop.in',
  buyer_phone: '+919848012345',
  seller_shop: 'Sri Lakshmi <Kirana>',
  seller_email: 'seller@shop.in',
  seller_phone: '+919000000101',
  seller_address: 'Main Road, Guntur',
  pickup_code: null,
  ...over,
});

describe('order emails', () => {
  it('placed: buyer hears it is waiting for the seller, seller hears about the new order', () => {
    const mails = buildMails('placed', deal(), 'https://stock-loop.vercel.app');
    expect(mails.map((m) => m.to)).toEqual(['buyer@shop.in', 'seller@shop.in']);
    expect(mails[0].subject).toBe('Your order is placed – waiting for Sri Lakshmi <Kirana>');
    expect(mails[0].text).toContain('₹180 (pay at pickup)');
    expect(mails[1].subject).toBe('New order from Spideyy');
    expect(mails[0].html).toContain('Sri Lakshmi &lt;Kirana&gt;'); // escaped in HTML
    expect(mails[0].html).not.toContain('<Kirana>');
    expect(mails[0].text).toContain('https://stock-loop.vercel.app/deals');
  });

  it('accepted: buyer gets the seller mobile, address and pickup code; the seller does not get the code', () => {
    const [toBuyer, toSeller] = buildMails('accepted', deal({ status: 'held', pickup_code: '4821' }), 'https://x.app/');
    expect(toBuyer.to).toBe('buyer@shop.in');
    expect(toBuyer.text).toContain('+91 90000 00101');
    expect(toBuyer.text).toContain('Pickup address: Main Road, Guntur');
    expect(toBuyer.text).toContain('Pickup code: 4821');
    expect(toSeller.to).toBe('seller@shop.in');
    expect(toSeller.text).not.toContain('4821');
    expect(toSeller.html).not.toContain('4821');
  });

  it('cancelled by the buyer tells the seller; declined tells the buyer', () => {
    expect(buildMails('cancelled', deal({ status: 'cancelled', cancel_reason: 'cancelled_by_buyer' }), 'https://x.app').map((m) => m.to)).toEqual(['seller@shop.in']);
    expect(buildMails('cancelled', deal({ status: 'cancelled', cancel_reason: 'cancelled_by_seller' }), 'https://x.app').map((m) => m.to)).toEqual(['buyer@shop.in']);
    expect(buildMails('declined', deal({ status: 'cancelled', cancel_reason: 'declined' }), 'https://x.app').map((m) => m.to)).toEqual(['buyer@shop.in']);
  });

  it('skips test-store addresses that cannot receive mail', () => {
    const mails = buildMails('placed', deal({ seller_email: 'guntur1@example.com' }), 'https://x.app');
    expect(mails.map((m) => m.to)).toEqual(['buyer@shop.in']);
    expect(buildMails('placed', deal({ seller_email: 'stockloop1@demo.com' }), 'https://x.app').map((m) => m.to)).toEqual(['buyer@shop.in']);
  });

  it('swaps say what is offered instead of a price', () => {
    const [m] = buildMails('placed', deal({ kind: 'swap', total_price: 0, offered_item_name: 'Paper cups', offered_quantity: 50, offered_unit: 'piece' }), 'https://x.app');
    expect(m.subject).toContain('swap request');
    expect(m.text).toContain('in exchange for 50 piece Paper cups');
    expect(m.text).not.toContain('₹');
  });
});
