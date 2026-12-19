import { describe, expect, it } from 'vitest';
import { joinFinals, soundsLikeRequest } from '../../src/lib/useVoiceSearch';

describe('voice search', () => {
  it('joins final pieces, including a pause between quantity and item', () => {
    expect(joinFinals(['I need 8 packs of', ' takeaway boxes'])).toBe('I need 8 packs of takeaway boxes');
  });
  it('does not repeat words when a browser resends earlier words', () => {
    expect(joinFinals(['8 packs', '8 packs of takeaway boxes'])).toBe('8 packs of takeaway boxes');
    expect(joinFinals(['8 packs of takeaway boxes', '8 packs'])).toBe('8 packs of takeaway boxes');
    expect(joinFinals(['', '  '])).toBe('');
  });
  it('sends by itself only what sounds like a stock request', () => {
    expect(soundsLikeRequest('I need 8 packs of takeaway boxes')).toBe(true);
    expect(soundsLikeRequest('నాకు ఎనిమిది ప్యాకెట్ల టేక్‌అవే బాక్సులు కావాలి')).toBe(true);
    expect(soundsLikeRequest('मुझे टेकअवे बॉक्स के आठ पैक चाहिए।')).toBe(true);
    expect(soundsLikeRequest('paper cups')).toBe(true);
    // Background noise heard as words waits for a tap.
    expect(soundsLikeRequest('countries')).toBe(false);
    expect(soundsLikeRequest('Last report August Padminar ka natya.')).toBe(false);
    expect(soundsLikeRequest('8')).toBe(false);
  });
});
