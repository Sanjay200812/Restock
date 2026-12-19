import { t } from './i18n';
import type { Area } from './types';

const KEY = 'stockloop.area';

/** Distance in km between two points on Earth (haversine). */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The area whose town centre is closest to this point, with its distance. */
export function nearestArea(areas: Area[], here: { lat: number; lng: number }): { area: Area; km: number } | null {
  let best: { area: Area; km: number } | null = null;
  for (const area of areas) {
    if (area.latitude == null || area.longitude == null) continue;
    const km = distanceKm(here, { lat: area.latitude, lng: area.longitude });
    if (!best || km < best.km) best = { area, km };
  }
  return best;
}

/**
 * Ask the browser for the visitor's position. The position stays in the browser:
 * it is only compared with the area list. Rejects with a plain-language reason.
 */
export function detectPosition(timeoutMs = 10_000): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error(t('This browser cannot share its location.')));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) =>
        reject(
          new Error(
            t(
              e.code === e.PERMISSION_DENIED
                ? 'Location is turned off for this site.'
                : e.code === e.TIMEOUT
                  ? 'Finding your location took too long.'
                  : 'Your location is not available right now.',
            ),
          ),
        ),
      { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 10 * 60_000 },
    );
  });
}

export function rememberArea(id: string) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private mode: fine */
  }
}

export function rememberedArea(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
