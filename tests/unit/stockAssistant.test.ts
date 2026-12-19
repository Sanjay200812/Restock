/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { guessIntent, parseStockIntent, stockAssistant, thinkingFor } from '../../api/stock-assistant';
import { filterStockResults, ownWords } from '../../src/lib/stockAssistant';

describe('stock assistant', () => {
  it('accepts validated search intent and strips wildcard characters', () => {
    expect(parseStockIntent('{"query":"takeaway% boxes_","quantity":8,"unit":"pack"}'))
      .toEqual({ query: 'takeaway boxes', quantity: 8, unit: 'pack' });
  });
  it('rejects invalid quantities and units', () => {
    expect(() => parseStockIntent('{"query":"cups","quantity":-1,"unit":"pack"}')).toThrow();
    expect(() => parseStockIntent('{"query":"cups","quantity":3,"unit":"pallet"}')).toThrow();
  });
  it('does not substitute units or display insufficient quantities', () => {
    const row = { id: '1', name: 'cups', unit: 'packs', shop_id: 's', price_per_unit: 100, quantity_available: 8, shops: { name: 'Shop' } };
    expect(filterStockResults([row, { ...row, id: '2', quantity_available: 7 }, { ...row, id: '3', unit: 'piece' }],
      { query: 'cups', quantity: 8, unit: 'pack' })).toEqual([row]);
  });
});

async function callAssistant(key: string, token?: string) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ question: '8 packs of takeaway boxes' }))]), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
  }) as unknown as IncomingMessage;
  const res = { statusCode: 0, body: '', setHeader() {}, end(body: string) { this.body = body; } };
  await stockAssistant({ url: 'https://stockloop.example', publishableKey: 'test', geminiKey: key, model: 'gemini-test' })(req, res as unknown as ServerResponse);
  return { status: res.statusCode, payload: JSON.parse(res.body) };
}

afterEach(() => vi.unstubAllGlobals());

describe('stock assistant API', () => {
  it('without a Gemini key the built-in reader still answers, and Google is never called', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect(await callAssistant('')).toMatchObject({ status: 200, payload: { query: 'takeaway boxes', quantity: 8, unit: 'pack' } });
    expect(upstream).not.toHaveBeenCalled();
  });
  it('works signed out, and still answers when Gemini fails', async () => {
    const upstream = vi.fn(async () => new Response('{"error":"model not found"}', { status: 404 }));
    vi.stubGlobal('fetch', upstream);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await callAssistant('server-secret');
    expect(r).toMatchObject({ status: 200, payload: { query: 'takeaway boxes', quantity: 8, unit: 'pack' } });
    // only Google was called, never Supabase, and no sign-in header went to Google
    for (const [url] of upstream.mock.calls as unknown as [string][]) expect(url).toContain('generativelanguage.googleapis.com');
  });
  it('reads requests on its own when the AI is down', () => {
    expect(guessIntent('I need 10 kg sona masoori rice')).toEqual({ query: 'sona masoori rice', quantity: 10, unit: 'kg' });
    expect(guessIntent('5 litres sunflower oil kavali')).toEqual({ query: 'sunflower oil', quantity: 5, unit: 'litre' });
    expect(guessIntent('biyyam 25 kgs')).toEqual({ query: 'rice', quantity: 25, unit: 'kg' });
    expect(guessIntent('paper cups please')).toEqual({ query: 'paper cups', quantity: 1, unit: '' });
  });
  it('sends thinkingLevel only to Gemini 3 models', () => {
    expect(thinkingFor('gemini-3.5-flash-lite')).toHaveProperty('thinkingConfig');
    expect(thinkingFor('gemini-2.5-flash-lite')).toEqual({});
    expect(thinkingFor('gemini-flash-lite-latest')).toEqual({});
  });
  it('passes only the stock question to Google, after verifying the signed-in user', async () => {
    const upstream = vi.fn(async (url: string, init: RequestInit) => {
      if (url === 'https://stockloop.example/auth/v1/user') {
        expect(new Headers(init.headers).get('authorization')).toBe('Bearer session-token');
        return Response.json({ id: 'test-user' });
      }
      expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent');
      expect(new Headers(init.headers).get('x-goog-api-key')).toBe('server-secret');
      expect(new Headers(init.headers).get('authorization')).toBeNull();
      const body = JSON.parse(String(init.body));
      expect(body.contents).toEqual([{ role: 'user', parts: [{ text: '8 packs of takeaway boxes' }] }]);
      return Response.json({ candidates: [{ content: { parts: [{ text: '{"query":"takeaway boxes","quantity":8,"unit":"pack"}' }] } }] });
    });
    vi.stubGlobal('fetch', upstream);
    expect(await callAssistant('server-secret', 'session-token')).toEqual({
      status: 200, payload: { query: 'takeaway boxes', quantity: 8, unit: 'pack' },
    });
    expect(upstream).toHaveBeenCalledTimes(2);
  });
});
describe('own words', () => {
  it('keeps the item words the shopper typed and drops filler and units', () => {
    expect(ownWords('need atukulu')).toEqual(['atukulu']);
    expect(ownWords('naaku 5 kg sona masoori kavali')).toEqual(['sona', 'masoori']);
    expect(ownWords('I need 10 kg')).toEqual([]);
  });
});

describe('built-in reader understands Hindi and Telugu script', () => {
  it('reads Hindi and Telugu questions', () => {
    expect(guessIntent('मुझे 5 किलो चावल चाहिए')).toEqual({ query: 'rice', quantity: 5, unit: 'kg' });
    expect(guessIntent('mujhe 2 litre tel chahiye')).toEqual({ query: 'oil', quantity: 2, unit: 'litre' });
    expect(guessIntent('నాకు 10 కిలోలు బియ్యం కావాలి')).toEqual({ query: 'rice', quantity: 10, unit: 'kg' });
  });
});
