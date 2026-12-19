import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, ids, Session, TEST_DATABASE_URL, type TestDb } from './harness';

/** Listing photos: only the seller saves them; everyone sees photos of listed items. */
const run = TEST_DATABASE_URL ? describe : describe.skip;

// A real (tiny) PNG, larger than the 100-byte minimum.
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(300, 7)]).toString('base64');

run('listing photos', () => {
  let db: TestDb;
  let packaging: Session; // owns the takeaway boxes listing
  let cafe: Session;
  let anon: Session;

  beforeAll(async () => {
    db = await createTestDb();
    packaging = await Session.open(db.dbUrl, ids.packagingUser);
    cafe = await Session.open(db.dbUrl, ids.cafeUser);
    anon = await Session.open(db.dbUrl, null);
  }, 60_000);

  afterAll(async () => {
    for (const s of [packaging, cafe, anon]) await s?.close();
    await db?.close();
  });

  beforeEach(async () => {
    await db.admin.query('delete from public.listing_photos');
    await db.admin.query(`update public.listings set photo_at = null, photo_source = null, status = 'active' where id = $1`, [ids.boxes]);
  });

  it('seller saves a photo; anyone can see it while the item is listed', async () => {
    const at = await packaging.rpc<string>('set_listing_photo', { p_listing_id: ids.boxes, p_mime: 'image/png', p_base64: PNG, p_source: 'upload' });
    expect(at).toBeTruthy();
    const { rows } = await db.admin.query('select photo_at, photo_source from public.listings where id = $1', [ids.boxes]);
    expect(rows[0].photo_source).toBe('upload');
    const seen = await anon.rpc<{ mime: string; data: string }>('listing_photo', { p_listing_id: ids.boxes });
    expect(seen.mime).toBe('image/png');
    expect(seen.data).toBe(PNG);

    // Archived: hidden from others, still visible to the seller.
    await db.admin.query(`update public.listings set status = 'archived' where id = $1`, [ids.boxes]);
    expect(await anon.rpc('listing_photo', { p_listing_id: ids.boxes })).toBeNull();
    expect(await cafe.rpc('listing_photo', { p_listing_id: ids.boxes })).toBeNull();
    expect((await packaging.rpc<{ mime: string }>('listing_photo', { p_listing_id: ids.boxes })).mime).toBe('image/png');
  });

  it('a new photo replaces the old one, and removing clears it', async () => {
    await packaging.rpc('set_listing_photo', { p_listing_id: ids.boxes, p_mime: 'image/png', p_base64: PNG, p_source: 'generated' });
    await packaging.rpc('set_listing_photo', { p_listing_id: ids.boxes, p_mime: 'image/jpeg', p_base64: PNG, p_source: 'upload' });
    const { rows } = await db.admin.query('select count(*)::int as n, max(mime) as mime from public.listing_photos');
    expect(rows[0]).toEqual({ n: 1, mime: 'image/jpeg' });
    await packaging.rpc('remove_listing_photo', { p_listing_id: ids.boxes });
    const after = await db.admin.query('select photo_at from public.listings where id = $1', [ids.boxes]);
    expect(after.rows[0].photo_at).toBeNull();
    expect(await anon.rpc('listing_photo', { p_listing_id: ids.boxes })).toBeNull();
  });

  it('other shops and visitors cannot set or remove the photo', async () => {
    await expect(cafe.rpc('set_listing_photo', { p_listing_id: ids.boxes, p_mime: 'image/png', p_base64: PNG })).rejects.toThrow(/not found in your shop/);
    await expect(anon.rpc('set_listing_photo', { p_listing_id: ids.boxes, p_mime: 'image/png', p_base64: PNG })).rejects.toThrow();
    await expect(cafe.rpc('remove_listing_photo', { p_listing_id: ids.boxes })).rejects.toThrow(/not found in your shop/);
    // No direct table access at all.
    await expect(cafe.query('select * from public.listing_photos')).rejects.toThrow(/permission denied/);
    await expect(anon.query('select * from public.listing_photos')).rejects.toThrow(/permission denied/);
  });

  it('rejects wrong types, bad data and huge photos', async () => {
    const set = (mime: string, b64: string, source = 'upload') =>
      packaging.rpc('set_listing_photo', { p_listing_id: ids.boxes, p_mime: mime, p_base64: b64, p_source: source });
    await expect(set('image/svg+xml', PNG)).rejects.toThrow(/JPEG, WebP or PNG/);
    await expect(set('image/png', PNG, 'internet')).rejects.toThrow(/Unknown photo source/);
    await expect(set('image/png', '***not base64***')).rejects.toThrow(/could not be read/);
    await expect(set('image/png', Buffer.alloc(20).toString('base64'))).rejects.toThrow(/too large|smaller/);
    await expect(set('image/png', Buffer.alloc(400_001, 1).toString('base64'))).rejects.toThrow(/too large/);
  });
});
