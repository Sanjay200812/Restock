/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { parseStockIntent, stockAssistant } from '../../api/stock-assistant';
import { filterStockResults } from '../../src/lib/stockAssistant';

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
  it('returns an honest setup message when the key is missing', async () => {
    expect(await callAssistant('')).toMatchObject({ status: 503, payload: { error: expect.stringContaining('not set up') } });
  });
  it('requires sign-in before making a Gemini request', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await callAssistant('server-secret')).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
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