import { describe, expect, it } from 'vitest';
import { itemEmoji } from '../../src/lib/itemEmoji';

describe('item emoji', () => {
  it('picks an emoji from the item name', () => {
    expect(itemEmoji('Bath soap', '🛒')).toBe('🧼');
    expect(itemEmoji('Tea powder 250g', '🛒')).toBe('🍵');
    expect(itemEmoji('Takeaway boxes', '📦')).toBe('🥡');
    expect(itemEmoji('Paper cups 200 ml', '🥤')).toBe('🥤');
    expect(itemEmoji('Sona masoori rice 25kg', '🌾')).toBe('🍚');
    expect(itemEmoji('Rice bran oil', '🫙')).toBe('🫙');
    expect(itemEmoji('Toor dal', '🛒')).toBe('🫘');
  });
  it('understands Telugu and Hindi words', () => {
    expect(itemEmoji('బియ్యం', '🛒')).toBe('🍚');
    expect(itemEmoji('चाय पत्ती', '🛒')).toBe('🍵');
    expect(itemEmoji('సబ్బు', '🛒')).toBe('🧼');
  });
  it('falls back to the category icon', () => {
    expect(itemEmoji('Something unusual', '🏷️')).toBe('🏷️');
  });
});
