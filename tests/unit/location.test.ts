import { describe, expect, it } from 'vitest';
import { distanceKm, nearestArea } from '../../src/lib/location';

const areas = [
  { id: 'nrt', name: 'Narasaraopet', latitude: 16.235, longitude: 80.0493 },
  { id: 'gnt', name: 'Guntur', latitude: 16.3067, longitude: 80.4365 },
  { id: 'clp', name: 'Chilakaluripet', latitude: 16.0896, longitude: 80.1673 },
  { id: 'mtk', name: 'Mothadaka', latitude: 16.4707, longitude: 80.4031 },
  { id: 'nopos', name: 'No position', latitude: null, longitude: null },
];

describe('nearest area', () => {
  it('measures Guntur to Narasaraopet as about 42 km', () => {
    const km = distanceKm({ lat: 16.3067, lng: 80.4365 }, { lat: 16.235, lng: 80.0493 });
    expect(km).toBeGreaterThan(38);
    expect(km).toBeLessThan(46);
  });

  it('picks the closest town centre', () => {
    expect(nearestArea(areas, { lat: 16.30, lng: 80.45 })?.area.name).toBe('Guntur');
    expect(nearestArea(areas, { lat: 16.46, lng: 80.40 })?.area.name).toBe('Mothadaka');
    expect(nearestArea(areas, { lat: 16.10, lng: 80.16 })?.area.name).toBe('Chilakaluripet');
    expect(nearestArea(areas, { lat: 16.24, lng: 80.05 })?.area.name).toBe('Narasaraopet');
  });

  it('skips areas without a position and returns null when none have one', () => {
    expect(nearestArea([areas[4]], { lat: 16, lng: 80 })).toBeNull();
  });
});
