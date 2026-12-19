import { describe, expect, it } from 'vitest';
import { buildMails, type DealInfo, pickSender, qty } from '../../api/deal-email';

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
    expect(mails[0].text).toContain('Total: ₹180 (paid in person at pickup)');
    expect(mails[0].text).toContain('Quantity: 2 packs');
    expect(mails[1].text).toContain('Quantity: 2 packs');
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

  it('every step emails both shops, each with the right wording', () => {
    const both = ['buyer@shop.in', 'seller@shop.in'];
    const byBuyer = buildMails('cancelled', deal({ status: 'cancelled', cancel_reason: 'cancelled_by_buyer' }), 'https://x.app');
    expect(byBuyer.map((m) => m.to)).toEqual(both);
    expect(byBuyer[0].text).toContain('You cancelled your order');
    const declined = buildMails('declined', deal({ status: 'cancelled', cancel_reason: 'declined' }), 'https://x.app');
    expect(declined.map((m) => m.to)).toEqual(both);
    expect(declined[1].text).toContain('You declined');
    for (const e of ['placed', 'accepted', 'picked_up'] as const) {
      expect(buildMails(e, deal({ status: e === 'placed' ? 'pending' : e === 'accepted' ? 'held' : 'picked_up' }), 'https://x.app').map((m) => m.to)).toEqual(both);
    }
  });

  it('skips test-store addresses that cannot receive mail', () => {
    const mails = buildMails('placed', deal({ seller_email: 'guntur1@example.com' }), 'https://x.app');
    expect(mails.map((m) => m.to)).toEqual(['buyer@shop.in']);
    expect(buildMails('placed', deal({ seller_email: 'stockloop1@demo.com' }), 'https://x.app').map((m) => m.to)).toEqual(['buyer@shop.in']);
  });

  it('swaps say what is offered instead of a price', () => {
    const [m] = buildMails('placed', deal({ kind: 'swap', total_price: 0, offered_item_name: 'Paper cups', offered_quantity: 50, offered_unit: 'piece' }), 'https://x.app');
    expect(m.subject).toContain('swap request');
    expect(m.text).toContain('In exchange: Paper cups — 50 pieces (no money)');
    expect(m.text).not.toContain('₹');
  });

  it('writes quantities the way people read them', () => {
    expect(qty(1, 'pack')).toBe('1 pack');
    expect(qty(3, 'pack')).toBe('3 packs');
    expect(qty(2, 'kg')).toBe('2 kg');
    expect(qty(2, 'pack of 5')).toBe('2 pack of 5');
  });

  it('uses Gmail when it is set up, else Resend, else nothing; EMAIL_PROVIDER can force one', () => {
    const base = { url: 'u', secretKey: 's', from: 'f', siteUrl: 'x' };
    expect(pickSender({ ...base, resendKey: '' })).toBeNull();
    expect(pickSender({ ...base, resendKey: 're_x', provider: 'smtp' })).toBeNull();
    expect(pickSender({ ...base, resendKey: '', smtp: { host: 'smtp.x.in', port: 587, user: 'u', pass: 'p' } })).toBeTypeOf('function');
    // Gmail address in SMTP_USER works without SMTP_HOST (Trinity Tech set-up).
    expect(pickSender({ ...base, resendKey: '', smtp: { host: '', port: 587, user: 'shop@gmail.com', pass: 'abcd efgh ijkl mnop' } })).toBeTypeOf('function');
    expect(pickSender({ ...base, resendKey: '', smtp: { host: '', port: 587, user: 'shop@zoho.in', pass: 'p' } })).toBeNull();
    expect(pickSender({ ...base, resendKey: 're_x' })).toBeTypeOf('function');
    expect(pickSender({ ...base, resendKey: '', gmailUser: 'a@gmail.com', gmailAppPassword: 'abcd efgh ijkl mnop' })).toBeTypeOf('function');
  });
});

describe('order emails in each shop’s language', () => {
  it('the buyer reads Telugu and the seller reads Hindi; numbers stay as digits', () => {
    const [toBuyer, toSeller] = buildMails('accepted', deal({ status: 'held', pickup_code: '4821', buyer_lang: 'te', seller_lang: 'hi' }), 'https://x.test');
    expect(toBuyer.subject).toBe('Sri Lakshmi <Kirana> మీ ఆర్డర్ ఒప్పుకున్నారు – పికప్‌కు సిద్ధం');
    expect(toBuyer.text).toContain('Bath soap — 2 ప్యాక్‌లు ఇప్పుడు మీ కోసం ఉంచారు.');
    expect(toBuyer.text).toContain('పికప్ కోడ్: 4821');
    expect(toBuyer.text).toContain('నా డీల్స్ తెరవండి: https://x.test/deals');
    expect(toBuyer.html).toContain('lang="te"');
    expect(toSeller.subject).toBe('आपने Spideyy का ऑर्डर मान लिया');
    expect(toSeller.text).toContain('कुल: ₹180 (पिकअप पर सीधे देने हैं)');
    expect(toSeller.text).toContain('दाम: प्रति पैक ₹90');
    expect(toSeller.text).not.toContain('4821');
  });

  it('no language chosen means English', () => {
    const [toBuyer] = buildMails('placed', deal({ buyer_lang: null }), 'https://x.test');
    expect(toBuyer.subject).toBe('Your order is placed – waiting for Sri Lakshmi <Kirana>');
  });

  it('every step has its words in Telugu and Hindi (no English left besides names and numbers)', () => {
    const states: [Parameters<typeof buildMails>[0], Partial<DealInfo>][] = [
      ['placed', {}],
      ['accepted', { status: 'held', pickup_code: '1234' }],
      ['declined', { status: 'cancelled', cancel_reason: 'declined' }],
      ['cancelled', { status: 'cancelled', cancel_reason: 'cancelled_by_buyer' }],
      ['cancelled', { status: 'cancelled', cancel_reason: 'cancelled_by_seller' }],
      ['picked_up', { status: 'picked_up' }],
    ];
    for (const lang of ['te', 'hi']) {
      for (const [event, over] of states) {
        for (const kind of ['order', 'swap'] as const) {
          const extra: Partial<DealInfo> = kind === 'swap' ? { kind, offered_item_name: 'Rice', offered_quantity: 3, offered_unit: 'bag' } : {};
          for (const m of buildMails(event, deal({ ...over, ...extra, buyer_lang: lang, seller_lang: lang }), 'https://x.test')) {
            // Remove names, the web address and the brand; nothing English may remain.
            const rest = m.text
              .replace(/https:\/\/\S+/g, '')
              .replace(/Sri Lakshmi <Kirana>|Spideyy|Bath soap|Rice|StockLoop|UPI|Main Road, Guntur/g, '');
            expect(rest, `${lang} ${event} ${kind}`).not.toMatch(/[A-Za-z]{2,}/);
          }
        }
      }
    }
  });
});
