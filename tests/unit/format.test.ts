import { describe, expect, it } from 'vitest';
import { formatMobile, formatRupees, gstinError, nextStep, normalizeMobile, plural, priceError, quantityError, statusLabels, unitError, unitPlural } from '../../src/lib/format';

const deal = (status: 'pending' | 'held' | 'picked_up' | 'cancelled', kind: 'order' | 'swap' = 'order') => ({
  status,
  kind,
  buyer_shop_id: 'buyer',
  seller_shop_id: 'seller',
});

describe('quantityError', () => {
  it('accepts positive whole numbers within stock', () => {
    expect(quantityError('8', 20)).toBeNull();
    expect(quantityError(' 20 ', 20)).toBeNull();
  });
  it.each([
    ['', 'Enter a quantity.'],
    ['0', 'at least 1'],
    ['-2', 'whole number'],
    ['2.5', 'whole number'],
    ['1e3', 'whole number'],
    ['ten', 'whole number'],
  ])('rejects %j', (raw, msg) => {
    expect(quantityError(raw, 20)).toContain(msg);
  });
  it('rejects more than available', () => {
    expect(quantityError('21', 20, 'pack')).toBe('Only 20 packs available.');
  });
});

describe('priceError', () => {
  it('accepts rupees with up to 2 decimals', () => {
    expect(priceError('100')).toBeNull();
    expect(priceError('99.50')).toBeNull();
    expect(priceError('0')).toBeNull();
  });
  it('rejects bad prices', () => {
    expect(priceError('-1')).not.toBeNull();
    expect(priceError('1.234')).not.toBeNull();
    expect(priceError('abc')).not.toBeNull();
    expect(priceError('')).not.toBeNull();
  });
});

describe('formatting', () => {
  it('formats rupees', () => {
    expect(formatRupees(800)).toBe('₹800');
    expect(formatRupees('99.5')).toBe('₹99.50');
  });
  it('pluralises units', () => {
    expect(plural(1, 'pack')).toBe('1 pack');
    expect(plural(8, 'pack')).toBe('8 packs');
    expect(plural(3, 'box')).toBe('3 boxes');
    expect(plural(5, 'kg')).toBe('5 kg');
  });
  it('uses plain-language status names', () => {
    expect(Object.values(statusLabels)).toEqual(['Waiting for Seller', 'Held for Pickup', 'Picked Up', 'Cancelled']);
  });
});

describe('units', () => {
  it('needs a word, not just a number', () => {
    expect(unitError('')).toMatch(/Choose a unit/);
    expect(unitError('5')).toMatch(/word/);
    expect(unitError('56')).toMatch(/word/);
    expect(unitError('5 pack')).toMatch(/Start the unit with a word/);
    expect(unitError('pack')).toBeNull();
    expect(unitError('pack of 5')).toBeNull();
    expect(unitError('కిలో')).toBeNull();
  });
  it('plural forms for labels', () => {
    expect(unitPlural('pack')).toBe('packs');
    expect(unitPlural('pcs')).toBe('pcs');
    expect(unitPlural('pack of 5')).toBe('pack of 5');
    expect(plural(2, 'pcs')).toBe('2 pcs');
  });
});

describe('nextStep: who acts next', () => {
  it('pending: seller must act', () => {
    expect(nextStep(deal('pending'), 'seller').actor).toBe('you');
    expect(nextStep(deal('pending'), 'buyer').actor).toBe('other');
  });
  it('held: buyer collects and pays, seller marks pickup', () => {
    expect(nextStep(deal('held'), 'buyer').text).toMatch(/pay at pickup/);
    expect(nextStep(deal('held', 'swap'), 'buyer').text).toMatch(/swap items/);
    expect(nextStep(deal('held'), 'seller').text).toMatch(/4-digit pickup code/);
    expect(nextStep(deal('held'), 'buyer').text).toMatch(/pickup code/);
  });
  it('finished deals need nobody', () => {
    expect(nextStep(deal('picked_up'), 'seller').actor).toBe('nobody');
    expect(nextStep(deal('cancelled'), 'buyer').actor).toBe('nobody');
  });
});

describe('sign-up field checks', () => {
  it('accepts Indian mobile numbers in common forms and rejects others', () => {
    expect(normalizeMobile('9848012345')).toBe('+919848012345');
    expect(normalizeMobile('098480 12345')).toBe('+919848012345');
    expect(normalizeMobile('+91 98480-12345')).toBe('+919848012345');
    expect(normalizeMobile('5848012345')).toBeNull();
    expect(normalizeMobile('98480')).toBeNull();
    expect(normalizeMobile('')).toBeNull();
    expect(formatMobile('+919848012345')).toBe('+91 98480 12345');
  });

  it('treats GSTIN as optional but checks its shape when given', () => {
    expect(gstinError('')).toBeNull();
    expect(gstinError(' 37abcde1234f1z5 ')).toBeNull();
    expect(gstinError('37ABCDE1234F1Z')).toMatch(/15 characters/);
  });
});
