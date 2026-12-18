import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

/**
 * Database test harness. Creates a fresh throwaway database on the server in
 * TEST_DATABASE_URL, loads a small Supabase stand-in, applies every migration in
 * supabase/migrations in order, then the demo seed. Never point this at a
 * Supabase project: it creates and drops databases.
 */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? '';

const root = join(import.meta.dirname, '..', '..');

export const ids = {
  narasaraopet: 'a0000000-0000-4000-8000-000000000001',
  guntur: 'a0000000-0000-4000-8000-000000000002',
  cafe: '5a000000-0000-4000-8000-000000000001',
  packaging: '5a000000-0000-4000-8000-000000000002',
  bakery: '5a000000-0000-4000-8000-000000000003',
  boxes: '1b000000-0000-4000-8000-000000000001',
  gunturCups: '1b000000-0000-4000-8000-000000000002',
  cakeBoxes: '1b000000-0000-4000-8000-000000000003',
  straws: '1b000000-0000-4000-8000-000000000004',
  cafeUser: 'c0000000-0000-4000-8000-000000000001',
  packagingUser: 'c0000000-0000-4000-8000-000000000002',
  bakeryUser: 'c0000000-0000-4000-8000-000000000003',
  outsiderUser: 'c0000000-0000-4000-8000-000000000009',
};

export interface TestDb {
  adminUrl: string;
  dbUrl: string;
  dbName: string;
  admin: pg.Client;
  close(): Promise<void>;
}

function withDb(url: string, db: string) {
  const u = new URL(url);
  u.pathname = '/' + db;
  return u.toString();
}

export async function createTestDb(): Promise<TestDb> {
  const dbName = `restock_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const server = new pg.Client({ connectionString: TEST_DATABASE_URL });
  await server.connect();
  await server.query(`create database ${dbName}`);
  await server.end();

  const dbUrl = withDb(TEST_DATABASE_URL, dbName);
  const admin = new pg.Client({ connectionString: dbUrl });
  await admin.connect();
  await admin.query(readFileSync(join(root, 'tests/db/supabase-shim.sql'), 'utf8'));
  const migDir = join(root, 'supabase/migrations');
  for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
    await admin.query(readFileSync(join(migDir, f), 'utf8'));
  }
  await admin.query(readFileSync(join(root, 'supabase/seed.sql'), 'utf8'));
  await admin.query(
    `insert into auth.users (id, email) values
       ($1, 'cafe@test.local'), ($2, 'packaging@test.local'), ($3, 'bakery@test.local'), ($4, 'outsider@test.local')`,
    [ids.cafeUser, ids.packagingUser, ids.bakeryUser, ids.outsiderUser],
  );
  await admin.query(
    `insert into public.shop_members (shop_id, user_id) values ($1, $2), ($3, $4), ($5, $6)`,
    [ids.cafe, ids.cafeUser, ids.packaging, ids.packagingUser, ids.bakery, ids.bakeryUser],
  );

  return {
    adminUrl: TEST_DATABASE_URL,
    dbUrl,
    dbName,
    admin,
    async close() {
      await admin.end();
      const s = new pg.Client({ connectionString: TEST_DATABASE_URL });
      await s.connect();
      await s.query(`drop database if exists ${dbName} with (force)`);
      await s.end();
    },
  };
}

/** A connection that behaves like a PostgREST request from one user (or anon). */
export class Session {
  private constructor(private client: pg.Client) {}

  static async open(dbUrl: string, userId: string | null): Promise<Session> {
    const client = new pg.Client({ connectionString: dbUrl });
    await client.connect();
    if (userId) {
      await client.query(`select set_config('request.jwt.claims', $1, false)`, [
        JSON.stringify({ sub: userId, role: 'authenticated' }),
      ]);
      await client.query('set role authenticated');
    } else {
      await client.query('set role anon');
    }
    return new Session(client);
  }

  query<T extends pg.QueryResultRow = any>(sql: string, params: unknown[] = []) {
    return this.client.query<T>(sql, params);
  }

  async rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const names = Object.keys(args);
    const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as result`;
    const res = await this.client.query(sql, Object.values(args));
    return res.rows[0]?.result as T;
  }

  close() {
    return this.client.end();
  }
}
