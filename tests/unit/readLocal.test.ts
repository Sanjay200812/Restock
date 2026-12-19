import { describe, expect, it } from 'vitest';
import { isClear, readLocal } from '../../src/lib/readLocal';

const AREAS = [
  { id: 'g', name: 'Guntur', name_en: 'Guntur' },
  { id: 'n', name: 'Narasaraopet', name_en: 'Narasaraopet' },
  { id: 'm', name: 'Mothadaka', name_en: 'Mothadaka' },
];
const pick = (r: ReturnType<typeof readLocal>) => ({ query: r.query, quantity: r.quantity, unit: r.unit });

describe('reading a spoken request without AI', () => {
  it('English', () => {
    expect(pick(readLocal('I need 8 packs of takeaway boxes'))).toEqual({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
    expect(pick(readLocal('I need eight packs of takeaway boxes.'))).toEqual({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
  });
  it('Telugu with an English product name (as the browser writes it)', () => {
    expect(pick(readLocal('నాకు ఎనిమిది ప్యాకెట్ల టేక్‌అవే బాక్సులు కావాలి'))).toEqual({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
    expect(pick(readLocal('నాకు 8 ప్యాకెట్ల టేక్ అవే బాక్సులు కావాలి'))).toEqual({ query: 'take away boxes', quantity: 8, unit: 'pack' });
  });
  it('Hindi with an English product name', () => {
    expect(pick(readLocal('मुझे टेकअवे बॉक्स के आठ पैक चाहिए।'))).toEqual({ query: 'takeaway box', quantity: 8, unit: 'pack' });
    expect(pick(readLocal('मुझे टेकअवे बॉक्स के 8 पैक चाहिए'))).toEqual({ query: 'takeaway box', quantity: 8, unit: 'pack' });
    expect(pick(readLocal('दो किलो चीनी चाहिए'))).toEqual({ query: 'sugar', quantity: 2, unit: 'kg' });
  });
  it('a pause between quantity and item (two final pieces joined)', () => {
    expect(pick(readLocal('8 packs of   takeaway boxes'))).toEqual({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
  });
  it('script digits and native item words', () => {
    expect(pick(readLocal('१० किलो चावल'))).toEqual({ query: 'rice', quantity: 10, unit: 'kg' });
    expect(pick(readLocal('పది కిలోల బియ్యం')).query).toContain('rice');
  });
  it('finds a named area and leaves it out of the item', () => {
    const r = readLocal('10 kg sugar in Guntur', AREAS);
    expect(r.area?.id).toBe('g');
    expect(r.query).toBe('sugar');
    expect(readLocal('గుంటూరులో 5 కిలో చక్కెర', AREAS).area?.id).toBe('g');
    expect(readLocal('नरसरावपेट में चीनी', AREAS).area?.id).toBe('n');
  });
  it('clear only when the item is known or listed, with no unread words', () => {
    expect(isClear(readLocal('8 packs of takeaway boxes'), [])).toBe(true);
    expect(isClear(readLocal('5 packs of masala vada mix'), ['Masala vada mix 200g'])).toBe(true);
    expect(isClear(readLocal('5 packs of something odd'), ['Takeaway boxes'])).toBe(false);
    expect(isClear(readLocal('నాకు 5 కిలోల వేరుశెనగ కావాలి'), [])).toBe(false); // unknown Telugu word
    expect(isClear(readLocal(''), [])).toBe(false);
  });
});
