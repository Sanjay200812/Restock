import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { firebaseSession, indianMobile, type FirebaseClaims } from '../../api/firebase-session';

const config: { url: string; secretKey: string; projectId: string; phoneCode?: string } = { url: 'https://stockloop.example', secretKey: 'server-secret', projectId: 'stockloop-test' };

async function call(claims: FirebaseClaims | Error, body: object = { idToken: 'firebase-token' }, cfg = config, headers: Record<string, string> = {}) {
  const verify = vi.fn(async () => {
    if (claims instanceof Error) throw claims;
    return claims;
  });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
  }) as unknown as IncomingMessage;
  const res = { statusCode: 0, body: '', setHeader() {}, end(b: string) { this.body = b; } };
  await firebaseSession(cfg, verify)(req, res as unknown as ServerResponse);
  return { status: res.statusCode, payload: JSON.parse(res.body), verify };
}

/** Fake Supabase: records calls, answers find_login / createUser / updateUser / generateLink. */
function fakeSupabase(found: object[]) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body });
    expect(new Headers(init?.headers).get('apikey')).toBe('server-secret');
    if (url.endsWith('/rest/v1/rpc/find_login')) return Response.json(found);
    if (url.endsWith('/auth/v1/admin/users')) return Response.json({ id: 'new-user', email: body.email });
    if (url.includes('/auth/v1/admin/users/')) return Response.json({ id: 'u1' });
    if (url.endsWith('/auth/v1/admin/generate_link')) return Response.json({ id: 'u1', hashed_token: 'one-time-hash', action_link: 'x' });
    throw new Error('unexpected ' + url);
  }));
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('Firebase sign-in endpoint', () => {
  it('says honestly when it is not set up', async () => {
    expect((await call({}, undefined, { ...config, secretKey: '' })).status).toBe(503);
  });

  it('refuses a token that does not verify, without touching Supabase', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await call(new Error('bad signature'))).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('a verified mobile number with no account is sent to Create account; no login is made', async () => {
    const calls = fakeSupabase([]);
    const r = await call({ sub: 'f1', phone_number: '+919848012345', firebase: { sign_in_provider: 'phone' } });
    expect(r).toMatchObject({ status: 200, payload: { status: 'new', phone: '+919848012345' } });
    expect(calls.map((c) => c.url)).toEqual(['https://stockloop.example/rest/v1/rpc/find_login']);
  });

  it('a verified mobile number on an account signs in and becomes a verified sign-in number', async () => {
    const calls = fakeSupabase([{ user_id: 'b0000000-0000-4000-8000-000000000001', email: 'shop@example.com', phone_verified: false }]);
    const r = await call({ sub: 'f1', phone_number: '+919848012345', firebase: { sign_in_provider: 'phone' } });
    expect(r).toMatchObject({ status: 200, payload: { status: 'ok', tokenHash: 'one-time-hash' } });
    expect(calls[0].body).toEqual({ p_email: null, p_phone: '+919848012345' });
    expect(calls[1]).toMatchObject({ url: 'https://stockloop.example/auth/v1/admin/users/b0000000-0000-4000-8000-000000000001', body: { phone: '+919848012345', phone_confirm: true } });
    expect(calls[2]).toMatchObject({ body: { type: 'magiclink', email: 'shop@example.com' } });
  });

  it('a new verified Google email gets a login (then /setup asks for the business)', async () => {
    const calls = fakeSupabase([]);
    const r = await call({ sub: 'f2', email: 'New@Gmail.com', email_verified: true, name: 'Ravi', firebase: { sign_in_provider: 'google.com' } });
    expect(r.payload).toEqual({ status: 'ok', tokenHash: 'one-time-hash' });
    expect(calls[1]).toMatchObject({ url: 'https://stockloop.example/auth/v1/admin/users', body: { email: 'new@gmail.com', email_confirm: true } });
  });

  it('refuses unverified emails, other providers and non-Indian numbers', async () => {
    fakeSupabase([]);
    expect((await call({ sub: 'x', email: 'a@b.com', email_verified: false, firebase: { sign_in_provider: 'google.com' } })).status).toBe(400);
    expect((await call({ sub: 'x', email: 'a@b.com', email_verified: true, firebase: { sign_in_provider: 'password' } })).status).toBe(400);
    expect((await call({ sub: 'x', phone_number: '+14155550100', firebase: { sign_in_provider: 'phone' } })).status).toBe(400);
    expect(indianMobile('+919848012345')).toBe('+919848012345');
    expect(indianMobile('+915848012345')).toBeNull();
  });

  it('linking a number needs a StockLoop sign-in', async () => {
    fakeSupabase([]);
    const r = await call({ sub: 'f1', phone_number: '+919848012345', firebase: { sign_in_provider: 'phone' } }, { idToken: 't', mode: 'link-phone' });
    expect(r.status).toBe(401);
  });
});

describe('Mobile number + sign-in code', () => {
  it('the right code signs an existing account in, without Firebase', async () => {
    const calls = fakeSupabase([{ user_id: 'b0000000-0000-4000-8000-000000000001', email: 'shop@example.com', phone_verified: true }]);
    const r = await call(new Error('Firebase must not be used'), { phone: '+919000000101', code: '123456' }, { ...config, projectId: '' });
    expect(r).toMatchObject({ status: 200, payload: { status: 'ok', tokenHash: 'one-time-hash' } });
    expect(r.verify).not.toHaveBeenCalled();
    expect(calls[0].body).toEqual({ p_email: null, p_phone: '+919000000101' });
  });

  it('a wrong code or a bad number is refused before Supabase is asked', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);
    expect((await call({}, { phone: '+919000000101', code: '000000' })).status).toBe(401);
    expect((await call({}, { phone: '+919000000101' })).status).toBe(401);
    expect((await call({}, { phone: '12345', code: '123456' })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('PHONE_LOGIN_CODE can change the code', async () => {
    fakeSupabase([{ user_id: 'u1', email: 'shop@example.com', phone_verified: true }]);
    expect((await call({}, { phone: '+919000000101', code: '123456' }, { ...config, phoneCode: '654321' })).status).toBe(401);
    expect((await call({}, { phone: '+919000000101', code: '654321' }, { ...config, phoneCode: '654321' })).status).toBe(200);
  });
});
