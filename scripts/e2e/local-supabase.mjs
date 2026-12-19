// LOCAL BROWSER-TEST STAND-IN ONLY. Never deploy this.
//
// Serves the two Supabase endpoints the app uses, on one port, so the real
// frontend can be driven in a browser against a throwaway local PostgreSQL:
//   /auth/v1/*  → a tiny auth stand-in: mobile number + SMS code (the code is
//                 not sent anywhere; the test reads it from /__test/last-sms-code),
//                 adding a mobile number to a login (phone_change),
//                 email sign-up / sign-in (a new email account must be confirmed
//                 first: the test calls /__test/confirm-email; passwords are kept
//                 salted and hashed in this throwaway database only), and
//                 "Continue with Google": /authorize shows
//                 a local test page (instead of Google) where the test types an
//                 email and name, then redirects back with a one-time PKCE code
//                 that /token exchanges for an HS256 JWT session.
//   /rest/v1/*  → a minimal REST stand-in for the request shapes this app sends
//                 (selects with simple filters/order/limit, a few foreign-key
//                 embeds, and rpc calls). Each request runs as the caller's
//                 database role (anon / authenticated) with their JWT claims
//                 set, so Row Level Security and the real database functions
//                 from supabase/migrations make every access decision.
// Env: PORT (default 54321), DATABASE_URL, JWT_SECRET (random per run).
import { createHash, createHmac, randomUUID } from 'node:crypto';
import http from 'node:http';
import pg from 'pg';

const PORT = Number(process.env.PORT ?? 54321);
const JWT_SECRET = process.env.JWT_SECRET;
const DATABASE_URL = process.env.DATABASE_URL;
if (!JWT_SECRET || !DATABASE_URL) throw new Error('JWT_SECRET and DATABASE_URL are required');

// One-time sign-in codes and the names typed on the test page (memory only).
const codes = new Map(); // code -> { userId, challenge }
const metadata = new Map(); // userId -> user_metadata
const providers = new Map(); // userId -> Set of sign-in methods ('google', 'email', 'phone')
const unconfirmed = new Set(); // userIds of email sign-ups that have not opened their link yet
const smsCodes = new Map(); // phone digits -> 6-digit code (this run only)
const phoneChanges = new Map(); // phone digits -> userId waiting to add that number
const addProvider = (id, p) => providers.set(id, new Set([...(providers.get(id) ?? []), p]));
const newCode = (phone) => smsCodes.set(phone, String(Math.floor(100000 + Math.random() * 900000)));
const hashPw = (id, pw) => createHash('sha256').update(`${id}:${pw}`).digest('hex');

const pool = new pg.Pool({ connectionString: DATABASE_URL });
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function sign(payload) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  const sig = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

function verify(token) {
  const [h, b, s] = (token ?? '').split('.');
  if (!h || !b || !s) return null;
  const expected = createHmac('sha256', JWT_SECRET).update(`${h}.${b}`).digest('base64url');
  if (expected !== s) return null;
  const payload = JSON.parse(Buffer.from(b, 'base64url').toString());
  if (payload.exp && payload.exp < Date.now() / 1000) return null;
  return payload;
}

function userJson(row) {
  const list = [...(providers.get(row.id) ?? ['google'])];
  return {
    id: row.id, aud: 'authenticated', role: 'authenticated', email: row.email ?? '', phone: row.phone ?? '',
    app_metadata: { provider: list[0], providers: list },
    user_metadata: metadata.get(row.id) ?? {},
    identities: list.map((provider) => ({ id: `${row.id}-${provider}`, user_id: row.id, provider, identity_data: {} })),
    created_at: new Date().toISOString(),
  };
}

// Like Supabase, each sign-in is a session; signing out ends it, and then its tokens stop working.
const endedSessions = new Set();
const userSessions = new Map();

function session(row, sid = randomUUID()) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  if (!userSessions.has(row.id)) userSessions.set(row.id, new Set());
  userSessions.get(row.id).add(sid);
  return {
    access_token: sign({ sub: row.id, session_id: sid, role: 'authenticated', aud: 'authenticated', email: row.email ?? '', phone: row.phone ?? '', exp }),
    token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `${row.id}.${sid}`,
    user: userJson(row),
  };
}

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'access-control-expose-headers': 'content-range, content-profile, x-total-count',
};

function send(res, status, body) {
  res.writeHead(status, { ...cors, 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString();
}

const badLogin = { error: 'invalid_grant', error_description: 'Invalid or used sign-in code', msg: 'Invalid or used sign-in code', code: 'bad_code_verifier' };

const escapeHtml = (x) => String(x).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function localOnly(redirectTo) {
  try {
    const u = new URL(redirectTo);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost' ? u : null;
  } catch {
    return null;
  }
}

async function handleAuth(req, res, url) {
  if (url.pathname === '/auth/v1/authorize' && req.method === 'GET') {
    // Stands in for Google's account chooser.
    const p = url.searchParams;
    if (p.get('provider') !== 'google' || !localOnly(p.get('redirect_to') ?? '') || !p.get('code_challenge')) {
      return send(res, 400, { msg: 'Expected provider=google, a local redirect_to and a PKCE code_challenge' });
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(`<!doctype html><title>Local Google stand-in</title>
      <h1>Local test stand-in for Google sign-in</h1>
      <form method="post" action="/auth/v1/authorize">
        <input type="hidden" name="redirect_to" value="${escapeHtml(p.get('redirect_to'))}">
        <input type="hidden" name="challenge" value="${escapeHtml(p.get('code_challenge'))}">
        <label>Google email <input name="email" type="email" required></label>
        <label>Google name <input name="name"></label>
        <button>Continue</button>
      </form>`);
  }
  const raw = await readBody(req);
  if (url.pathname === '/auth/v1/authorize' && req.method === 'POST') {
    const f = new URLSearchParams(raw);
    const back = localOnly(f.get('redirect_to') ?? '');
    const email = (f.get('email') ?? '').trim().toLowerCase();
    if (!back || !email) return send(res, 400, { msg: 'bad form' });
    // The first Google sign-in creates the account, as Supabase does.
    const { rows: [row] } = await pool.query(
      `insert into auth.users (id, email) values ($1, $2)
       on conflict (email) do update set email = excluded.email returning id`,
      [randomUUID(), email],
    );
    if (f.get('name')) metadata.set(row.id, { ...metadata.get(row.id), full_name: f.get('name'), name: f.get('name') });
    addProvider(row.id, 'google');
    const code = randomUUID();
    codes.set(code, { userId: row.id, challenge: f.get('challenge') });
    back.searchParams.set('code', code);
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  const body = raw ? JSON.parse(raw) : {};
  if (url.pathname === '/auth/v1/otp' && req.method === 'POST') {
    const phone = String(body.phone ?? '').replace(/\D/g, '');
    if (!/^91[6-9]\d{9}$/.test(phone)) return send(res, 400, { code: 'validation_failed', msg: 'Invalid phone number format' });
    const { rows: [exists] } = await pool.query('select id from auth.users where phone = $1', [phone]);
    if (!exists && body.create_user === false) return send(res, 422, { code: 'otp_disabled', msg: 'Signups not allowed for otp' });
    newCode(phone);
    return send(res, 200, { message_id: randomUUID() });
  }
  // ---- admin calls from the server functions (secret key only)
  if (url.pathname === '/auth/v1/admin/generate_link' && req.method === 'POST') {
    if (!isServer(req)) return send(res, 401, { msg: 'secret key required' });
    const { rows: [u] } = await pool.query('select id from auth.users where email = lower($1)', [String(body.email ?? '')]);
    if (!u) return send(res, 404, { msg: 'User not found' });
    const hash = randomUUID();
    magicLinks.set(hash, u.id);
    return send(res, 200, { id: u.id, hashed_token: hash, action_link: 'x', properties: { hashed_token: hash } });
  }
  if (url.pathname.startsWith('/auth/v1/admin/users/') && req.method === 'PUT') {
    if (!isServer(req)) return send(res, 401, { msg: 'secret key required' });
    const id = url.pathname.split('/').pop();
    if (body.phone) await pool.query('update auth.users set phone = $2 where id::text = $1', [id, String(body.phone).replace(/\D/g, '')]);
    const { rows: [row] } = await pool.query('select id, email, phone from auth.users where id::text = $1', [id]);
    return row ? send(res, 200, userJson(row)) : send(res, 404, { msg: 'User not found' });
  }
  if (url.pathname === '/auth/v1/verify' && req.method === 'POST' && body.token_hash) {
    const id = magicLinks.get(String(body.token_hash));
    magicLinks.delete(String(body.token_hash)); // one-time
    if (!id) return send(res, 403, { code: 'otp_expired', msg: 'Token has expired or is invalid' });
    const { rows: [row] } = await pool.query('select id, email, phone from auth.users where id = $1', [id]);
    return send(res, 200, session(row));
  }
  if (url.pathname === '/auth/v1/verify' && req.method === 'POST' && body.phone) {
    const phone = String(body.phone).replace(/\D/g, '');
    const expected = smsCodes.get(phone);
    if (!expected || expected !== String(body.token)) return send(res, 403, { code: 'otp_expired', msg: 'Token has expired or is invalid' });
    smsCodes.delete(phone); // one-time
    if (body.type === 'phone_change') {
      const userId = phoneChanges.get(phone);
      phoneChanges.delete(phone);
      if (!userId) return send(res, 403, { code: 'otp_expired', msg: 'Token has expired or is invalid' });
      const { rows: [row] } = await pool.query('update auth.users set phone = $2 where id = $1 returning id, email, phone', [userId, phone]);
      addProvider(userId, 'phone');
      return send(res, 200, session(row));
    }
    let { rows: [row] } = await pool.query('select id, email, phone from auth.users where phone = $1', [phone]);
    if (!row) ({ rows: [row] } = await pool.query('insert into auth.users (id, phone) values ($1, $2) returning id, email, phone', [randomUUID(), phone]));
    return send(res, 200, session(row));
  }
  if (url.pathname === '/auth/v1/signup' && req.method === 'POST') {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!email || String(body.password ?? '').length < 6) return send(res, 422, { code: 'weak_password', msg: 'Password should be at least 6 characters.' });
    const { rows: [exists] } = await pool.query('select id from auth.users where email = $1', [email]);
    if (exists) return send(res, 422, { code: 'user_already_exists', msg: 'User already registered' });
    const id = randomUUID();
    const { rows: [row] } = await pool.query(
      'insert into auth.users (id, email, encrypted_password) values ($1, $2, $3) returning id, email, phone',
      [id, email, hashPw(id, body.password)],
    );
    metadata.set(row.id, body.data ?? {});
    addProvider(row.id, 'email');
    unconfirmed.add(row.id);
    return send(res, 200, userJson(row)); // no session until the email is confirmed, like Supabase with "Confirm email" on
  }
  if (url.pathname === '/auth/v1/resend' || url.pathname === '/auth/v1/recover') return send(res, 200, {});
  if (url.pathname === '/auth/v1/token') {
    const grant = url.searchParams.get('grant_type');
    let row;
    if (grant === 'password') {
      const { rows: [u] } = await pool.query('select id, email, phone, encrypted_password from auth.users where email = lower($1)', [String(body.email ?? '').trim()]);
      if (!u || !u.encrypted_password || u.encrypted_password !== hashPw(u.id, body.password)) {
        return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
      }
      if (unconfirmed.has(u.id)) return send(res, 400, { error: 'invalid_grant', error_description: 'Email not confirmed', msg: 'Email not confirmed', code: 'email_not_confirmed' });
      row = u;
    } else if (grant === 'pkce') {
      const entry = codes.get(body.auth_code);
      codes.delete(body.auth_code); // one-time
      const proof = createHash('sha256').update(String(body.code_verifier ?? '')).digest('base64url');
      if (!entry || proof !== entry.challenge) return send(res, 400, badLogin);
      ({ rows: [row] } = await pool.query('select id, email, phone from auth.users where id = $1', [entry.userId]));
    } else if (grant === 'refresh_token') {
      const [id, sid] = String(body.refresh_token ?? '').split('.');
      if (!sid || endedSessions.has(sid)) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token: Refresh Token Not Found' });
      ({ rows: [row] } = await pool.query('select id, email, phone from auth.users where id::text = $1', [id]));
      if (row) return send(res, 200, session(row, sid));
    }
    if (!row) return send(res, 400, badLogin);
    return send(res, 200, session(row));
  }
  if (url.pathname === '/auth/v1/user') {
    const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /i, ''));
    if (!claims?.sub) return send(res, 401, { msg: 'invalid JWT' });
    if (endedSessions.has(claims.session_id)) return send(res, 403, { code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' });
    if (req.method === 'PUT') {
      if (body.password !== undefined) {
        if (String(body.password).length < 6) return send(res, 422, { code: 'weak_password', msg: 'Password should be at least 6 characters.' });
        await pool.query('update auth.users set encrypted_password = $2 where id = $1', [claims.sub, hashPw(claims.sub, body.password)]);
      }
      if (body.data) {
        const merged = { ...metadata.get(claims.sub), ...body.data };
        for (const [k, v] of Object.entries(merged)) if (v === null) delete merged[k];
        metadata.set(claims.sub, merged);
        await pool.query('update auth.users set raw_user_meta_data = $2 where id = $1', [claims.sub, merged]);
      }
      if (body.phone) {
        const phone = String(body.phone).replace(/\D/g, '');
        const { rows: [taken] } = await pool.query('select id from auth.users where phone = $1 and id <> $2', [phone, claims.sub]);
        if (taken) return send(res, 422, { code: 'phone_exists', msg: 'A user with this phone number has already been registered' });
        phoneChanges.set(phone, claims.sub);
        newCode(phone);
      }
    }
    const { rows: [row] } = await pool.query('select id, email, phone from auth.users where id = $1', [claims.sub]);
    return row ? send(res, 200, userJson(row)) : send(res, 404, { msg: 'User not found' });
  }
  if (url.pathname === '/auth/v1/logout') {
    const claims = verify((req.headers.authorization ?? '').replace(/^Bearer /i, ''));
    if (claims?.sub) {
      const scope = url.searchParams.get('scope') || 'global';
      for (const sid of userSessions.get(claims.sub) ?? []) {
        if (scope === 'global' || (scope === 'local' && sid === claims.session_id) || (scope === 'others' && sid !== claims.session_id)) endedSessions.add(sid);
      }
    }
    return send(res, 204);
  }
  return send(res, 404, { msg: 'Not supported by the local stand-in' });
}

// ---- REST ------------------------------------------------------------------

const EMBEDS = {
  listings: { shops: { fk: 'shop_id', table: 'shops' } },
  shop_members: { shops: { fk: 'shop_id', table: 'shops' } },
  supply_offers: {
    shops: { fk: 'seller_shop_id', table: 'shops' },
    listings: { fk: 'listing_id', table: 'listings' },
  },
  deals: {
    'shops!deals_buyer_shop_id_fkey': { fk: 'buyer_shop_id', table: 'shops' },
    'shops!deals_seller_shop_id_fkey': { fk: 'seller_shop_id', table: 'shops' },
  },
};
const OPS = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function ident(x) {
  if (!/^[a-z_][a-z0-9_]*$/.test(x)) throw fail(400, `unsupported identifier ${x}`);
  return `"${x}"`;
}

function splitTop(sel) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of sel) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts.map((x) => x.trim()).filter(Boolean);
}

async function asCaller(claims, fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
    await client.query(claims.role === 'authenticated' ? 'set local role authenticated' : claims.role === 'service_role' ? 'set local role service_role' : 'set local role anon');
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

async function selectRows(client, table, url) {
  const params = url.searchParams;
  const cols = [];
  const embeds = [];
  for (const part of splitTop(params.get('select') ?? '*')) {
    const m = part.match(/^(?:([a-z_]+):)?([a-z_]+(?:![a-z_]+)?)\((.*)\)$/);
    if (m) {
      const [, alias, rel, inner] = m;
      const isInner = rel.endsWith('!inner');
      const key = isInner ? rel.slice(0, -'!inner'.length) : rel;
      const def = EMBEDS[table]?.[key];
      if (!def) throw fail(400, `unsupported embed ${part}`);
      embeds.push({ name: alias ?? key.split('!')[0], inner: isInner, cols: splitTop(inner), ...def });
    } else cols.push(part === '*' ? '*' : ident(part));
  }
  if (!cols.includes('*')) for (const e of embeds) cols.push(ident(e.fk));

  const where = [];
  const args = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const inList = v.match(/^in\.\((.*)\)$/);
    if (inList) {
      args.push(inList[1] ? inList[1].split(',').map((x) => x.replace(/^"|"$/g, '')) : []);
      where.push(`${ident(k)}::text = any($${args.length}::text[])`);
      continue;
    }
    const like = v.match(/^ilike\.(.*)$/);
    if (like) {
      args.push(like[1].replace(/\*/g, '%'));
      where.push(`${ident(k)}::text ilike $${args.length}`);
      continue;
    }
    if (k === 'or') {
      // or=(name.ilike.%a%,name.ilike.%b%)
      const parts = v.replace(/^\(|\)$/g, '').split(',').map((x) => x.match(/^([a-z_]+)\.ilike\.(.*)$/));
      if (parts.some((x) => !x)) throw fail(400, `unsupported filter ${k}=${v}`);
      where.push('(' + parts.map((x) => { args.push(x[2].replace(/\*/g, '%')); return `${ident(x[1])}::text ilike $${args.length}`; }).join(' or ') + ')');
      continue;
    }
    const m = v.match(/^(eq|neq|gt|gte|lt|lte)\.(.*)$/);
    if (!m) throw fail(400, `unsupported filter ${k}=${v}`);
    args.push(m[2]);
    const numeric = /^-?\d+(\.\d+)?$/.test(m[2]) && m[1] !== 'eq' && m[1] !== 'neq';
    where.push(numeric ? `${ident(k)} ${OPS[m[1]]} $${args.length}::numeric` : `${ident(k)}::text ${OPS[m[1]]} $${args.length}`);
  }
  let sql = `select ${cols.join(', ')} from public.${ident(table)}`;
  if (where.length) sql += ' where ' + where.join(' and ');
  const order = params.get('order');
  if (order) {
    sql += ' order by ' + order.split(',').map((o) => {
      const [c, dir] = o.split('.');
      return `${ident(c)} ${dir === 'desc' ? 'desc' : 'asc'}`;
    }).join(', ');
  }
  if (params.get('limit')) sql += ` limit ${Number(params.get('limit'))}`;

  let rows = (await client.query(sql, args)).rows;
  for (const e of embeds) {
    const fkIds = [...new Set(rows.map((r) => r[e.fk]).filter(Boolean))];
    const ecols = e.cols.includes('*') ? '*' : [...new Set([...e.cols, 'id'])].map(ident).join(', ');
    const found = fkIds.length
      ? (await client.query(`select ${ecols} from public.${ident(e.table)} where id = any($1::uuid[])`, [fkIds])).rows
      : [];
    const byId = new Map(found.map((r) => [r.id, r]));
    rows = rows.map((r) => {
      const hit = byId.get(r[e.fk]);
      const shown = hit && (e.cols.includes('*') ? hit : Object.fromEntries(e.cols.map((c) => [c, hit[c]])));
      return { ...r, [e.name]: shown ?? null };
    });
    if (e.inner) rows = rows.filter((r) => r[e.name]);
  }
  // PostgREST sends numeric columns as JSON numbers.
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, /price/.test(k) && v !== null ? Number(v) : v])));
}

async function callRpc(client, fn, args) {
  const { rows: [meta] } = await client.query(
    `select p.proretset, p.prorettype = 'void'::regtype as is_void
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = $1 limit 1`,
    [fn],
  );
  if (!meta) throw fail(404, `function ${fn} not found`);
  const names = Object.keys(args);
  const call = `public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(', ')})`;
  const vals = Object.values(args);
  if (meta.proretset) return (await client.query(`select * from ${call}`, vals)).rows;
  const r = (await client.query(`select ${call} as r`, vals)).rows[0].r;
  return meta.is_void ? null : r;
}

// The server functions (/api/*) call with this test-only secret key, like the real secret key.
const SECRET = 'sb_secret_local_test_only';
const isServer = (req) => req.headers.apikey === SECRET;
const magicLinks = new Map(); // one-time token hash -> user id

async function handleRest(req, res, url) {
  const claims = isServer(req) ? { role: 'service_role' } : verify((req.headers.authorization ?? '').replace(/^Bearer /i, '')) ?? { role: 'anon' };
  const path = url.pathname.replace(/^\/rest\/v1\//, '');
  try {
    if (path.startsWith('rpc/') && req.method === 'POST') {
      const raw = await readBody(req);
      const out = await asCaller(claims, (c) => callRpc(c, path.slice(4), raw ? JSON.parse(raw) : {}));
      return out === null ? send(res, 204) : send(res, 200, out);
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const rows = await asCaller(claims, (c) => selectRows(c, path, url));
      if ((req.headers.accept ?? '').includes('vnd.pgrst.object')) {
        if (rows.length > 1) return send(res, 406, { code: 'PGRST116', message: `Expected 1 row, got ${rows.length}`, details: null, hint: null });
        if (rows.length === 0) return send(res, 406, { code: 'PGRST116', message: 'Expected 1 row, got 0', details: null, hint: null });
        return send(res, 200, rows[0]);
      }
      return send(res, 200, rows);
    }
    return send(res, 405, { message: 'Only reads and rpc calls are supported (the app never writes tables directly).' });
  } catch (e) {
    const status = e.status ?? (['42501', '28000'].includes(e.code) ? 403 : 400);
    return send(res, status, { code: e.code ?? 'PGRST000', message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
  }
}

http
  .createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') return send(res, 204);
      const url = new URL(req.url, 'http://local');
      if (url.pathname === '/__test/last-sms-code') {
        // Local test helper only: the real Supabase sends this code by SMS.
        const phone = String(url.searchParams.get('phone') ?? '').replace(/\D/g, '');
        return send(res, 200, { code: smsCodes.get(phone) ?? null });
      }
      if (url.pathname === '/__test/confirm-email') {
        // Local test helper only: stands in for opening the confirmation link in the email.
        const { rows: [u] } = await pool.query('select id from auth.users where email = lower($1)', [url.searchParams.get('email') ?? '']);
        if (u) unconfirmed.delete(u.id);
        return send(res, 200, { confirmed: Boolean(u) });
      }
      if (url.pathname.startsWith('/auth/v1/')) return await handleAuth(req, res, url);
      if (url.pathname.startsWith('/rest/v1/')) return await handleRest(req, res, url);
      return send(res, 404, { msg: 'not found' });
    } catch (e) {
      console.error(e);
      send(res, 500, { msg: String(e) });
    }
  })
  .listen(PORT, '127.0.0.1', () => console.log(`local supabase stand-in on http://127.0.0.1:${PORT}`));
