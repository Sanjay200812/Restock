import { describe, expect, it } from 'vitest';
import { guessIntent, parseStockIntent } from '../../api/stock-assistant';
import { builtInTerms, mergeTerms, nameHas, sortStock, type SearchIntent } from '../../src/lib/searchTerms';
import { searchFor } from '../../src/lib/stockAssistant';

const row = (id: string, name: string, unit = 'pack', qty = 20, price = 100) => ({
  id, name, unit, price_per_unit: price, quantity_available: qty,
});
const ask = (query: string, over: Partial<SearchIntent> = {}): SearchIntent => ({
  query, quantity: 8, unit: 'pack', ...builtInTerms(query), ...over,
});

describe('Ask AI: exact matches and related items', () => {
  it('a shared word like "boxes" is not enough: Sweet boxes are not takeaway boxes', () => {
    const { exact, related } = sortStock([row('1', 'Sweet boxes')], ask('takeaway boxes'));
    expect(exact).toEqual([]);
    expect(related).toEqual([]); // not a listed alternative for takeaway boxes
  });

  it('finds the item itself, other spellings of it, and alternatives separately', () => {
    const rows = [
      row('a', 'Takeaway boxes 500 ml with lids'),
      row('b', 'Take away box (750 ml)'),
      row('c', 'Food containers, round'),
      row('d', 'Sweet boxes'),
      row('e', 'Paper cups'),
    ];
    const { exact, related } = sortStock(rows, ask('takeaway boxes'));
    expect(exact.map((h) => h.row.id).sort()).toEqual(['a', 'b']);
    expect(related.map((h) => h.row.id)).toEqual(['c']);
  });

  it('keeps pack sizes and units: 8 pieces are not 8 packs', () => {
    const { exact, related } = sortStock([row('p', 'Takeaway boxes', 'piece', 500)], ask('takeaway boxes'));
    expect(exact).toEqual([]);
    expect(related).toHaveLength(1);
    expect(related[0].otherUnit).toBe(true);
  });

  it('shows too-small stock last and says so, never as enough', () => {
    const { exact } = sortStock([row('s', 'Takeaway boxes', 'pack', 5, 50), row('b', 'Takeaway boxes', 'pack', 12, 90)], ask('takeaway boxes'));
    expect(exact.map((h) => [h.row.id, h.enough])).toEqual([['b', true], ['s', false]]);
  });

  it('"rice" does not match rice bran oil', () => {
    expect(sortStock([row('o', 'Rice bran oil', 'litre')], ask('rice', { unit: '' })).exact).toEqual([]);
    expect(sortStock([row('r', 'Sona masoori rice 25 kg bag', 'bag')], ask('rice', { unit: '' })).exact).toHaveLength(1);
  });

  it('nothing at all gives two empty lists (the panel then offers Request this item)', () => {
    expect(sortStock([row('x', 'Bath soap')], ask('aluminium foil'))).toEqual({ exact: [], related: [] });
  });

  it('a related search keeps the quantity and unit, and does not suggest itself again', () => {
    const first = ask('takeaway boxes');
    const next = searchFor('food containers', first);
    expect(next).toMatchObject({ query: 'food containers', quantity: 8, unit: 'pack' });
    expect(next.related).not.toContain('food containers');
  });

  it('spacing and plurals still match the same item', () => {
    expect(nameHas('TAKE-AWAY BOXES', 'takeaway box')).toBe(true);
    expect(nameHas('Paper cup', 'paper cups')).toBe(true);
    expect(nameHas('Paper straws', 'paper cups')).toBe(false);
  });
});

describe('Ask AI: words from the AI and the built-in list', () => {
  it('suggests food containers, meal boxes and food packaging for takeaway boxes, without Gemini', () => {
    const r = guessIntent('8 packs of takeaway boxes');
    expect(r).toMatchObject({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
    expect(r.related.slice(0, 3)).toEqual(['food containers', 'meal boxes', 'food packaging']);
    expect(r.aliases).toContain('parcel boxes');
  });

  it('mixed Telugu, Hindi and English questions still get the item and its suggestions', () => {
    expect(guessIntent('naaku 10 kg biyyam kavali')).toMatchObject({ query: 'rice', quantity: 10, unit: 'kg' });
    expect(guessIntent('मुझे 2 पैक चाय पत्ती चाहिए')).toMatchObject({ query: 'tea powder', quantity: 2, unit: 'pack' });
    expect(guessIntent('మాకు 5 కిలోలు చక్కెర కావాలి').related).toContain('jaggery');
  });

  it('cleans what the AI sends: no long text, no symbols, no repeats, no stock claims', () => {
    const r = parseStockIntent(JSON.stringify({
      query: 'takeaway boxes', quantity: 8, unit: 'pack',
      aliases: ['Take away boxes', 'take away boxes', '<script>', 42],
      related: ['Food containers', 'x'.repeat(80), 'takeaway boxes', 'meal boxes'],
    }));
    // "Take away boxes" is the asked item itself; "<script>" and 42 are dropped.
    expect(r.aliases).not.toContain('take away boxes');
    expect(r.aliases).not.toContain('script');
    expect(r.aliases).toContain('parcel boxes');
    expect(r.related).toEqual(expect.arrayContaining(['food containers', 'meal boxes']));
    expect(r.related).not.toContain('takeaway boxes');
    expect(r.related.every((x) => x.length <= 40)).toBe(true);
  });

  it('an unknown item gets no made-up suggestions', () => {
    expect(mergeTerms('brass lamps', {})).toEqual({ aliases: [], related: [] });
  });
});

describe('built-in reader and units the app does not use', () => {
  it('"5 rolls of aluminium foil" is the item aluminium foil, 5 of them', () => {
    expect(guessIntent('5 rolls of aluminium foil')).toMatchObject({ query: 'aluminium foil', quantity: 5, unit: '' });
  });
});
