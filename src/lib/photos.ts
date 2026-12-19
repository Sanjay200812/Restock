import { db } from './supabase';

/** The address of a listing's photo, or null if it has none. Changes when the photo changes. */
export function photoUrl(l: { id: string; photo_at?: string | null }): string | null {
  return l.photo_at ? `/api/listing-photo?id=${l.id}&v=${Date.parse(l.photo_at) || 0}` : null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That photo could not be read. Try a JPEG or PNG.'));
    img.src = src;
  });
}

/**
 * Make a photo small for the web: at most 640 px on its longest side, as JPEG,
 * under about 280 KB. Returns base64 without the "data:" prefix.
 */
export async function shrinkPhoto(source: Blob | string, max = 640): Promise<{ mime: 'image/jpeg'; base64: string }> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot prepare photos.');
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.55, 0.4]) {
      const base64 = canvas.toDataURL('image/jpeg', q).split(',')[1] ?? '';
      if (base64.length * 0.75 <= 280_000) return { mime: 'image/jpeg', base64 };
    }
    throw new Error('That photo is too large. Try a smaller one.');
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}

export async function saveListingPhoto(listingId: string, photo: { mime: string; base64: string }, source: 'upload' | 'generated') {
  const { error } = await db().rpc('set_listing_photo', { p_listing_id: listingId, p_mime: photo.mime, p_base64: photo.base64, p_source: source });
  if (error) throw new Error(error.message);
}

export async function removeListingPhoto(listingId: string) {
  const { error } = await db().rpc('remove_listing_photo', { p_listing_id: listingId });
  if (error) throw new Error(error.message);
}

/** Ask the server for an AI picture of the item, then make it small and save it. */
export async function makeListingPhoto(listingId: string): Promise<void> {
  const { data } = await db().auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch('/api/listing-photo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ listingId }),
  });
  const body = (await res.json().catch(() => ({}))) as { mime?: string; data?: string; error?: string };
  if (!res.ok || !body.data || !/^image\//.test(body.mime ?? '')) throw new Error(body.error || 'Could not make a picture right now.');
  const small = await shrinkPhoto(`data:${body.mime};base64,${body.data}`);
  await saveListingPhoto(listingId, small, 'generated');
}
