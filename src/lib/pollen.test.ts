import { describe, expect, it } from 'vitest';
import { isConus, parseTwcPollen, pollenCacheFresh, pollenUnavailableReason } from './pollen';

// Shape per developer.weather.com Daily Pollen Forecast Index example.
const TWC = {
  validTimeLocal: ['2026-05-26T00:00:00-0400', '2026-05-27T00:00:00-0400'],
  dayOfWeek: ['Tuesday', 'Wednesday'],
  totalPollenCountMean: [110, 94],
  totalPollenRiskMean: ['Moderate', 'Low'],
  totalPollenIndexMean: [2, 1],
  grassPollenCountMean: [4, 3],
  grassPollenRiskMean: ['Low', 'Low'],
  grassPollenIndexMean: [1, 1],
  treePollenCountMean: [106, 91],
  treePollenRiskMean: ['Moderate', 'Low'],
  treePollenIndexMean: [2, 1],
  weedPollenCountMean: [0, 0],
  weedPollenRiskMean: ['Low', 'Low'],
  weedPollenIndexMean: [1, 1],
  pollenSpecies: [
    {
      tree: {
        name: 'Tree',
        oak: { name: 'Oak', countMean: [40, 34], riskMean: ['Moderate', 'Moderate'] },
        pine: { name: 'Pine', countMean: [24, 21], riskMean: ['Moderate', 'Moderate'] },
      },
      grass: { name: 'Grass', grass: { name: 'Grass', countMean: [4, 3], riskMean: ['Low', 'Low'] } },
      weed: { name: 'Weed', ragweed: { name: 'Ragweed', countMean: [0, 0], riskMean: ['Low', 'Low'] } },
    },
  ],
};

describe('TWC pollen parsing', () => {
  it('maps days, categories, top species', () => {
    const p = parseTwcPollen(TWC);
    expect(p.days).toHaveLength(2);
    expect(p.days[0].date).toBe('2026-05-26');
    expect(p.days[0].total).toEqual({ risk: 'Moderate', index: 2, countMean: 110 });
    expect(p.days[0].tree.risk).toBe('Moderate');
    expect(p.days[1].grass.risk).toBe('Low');
    expect(p.topSpecies.map((s) => s.name)).toEqual(['Oak', 'Pine', 'Ragweed']);
  });
  it('malformed payload throws for fallback', () => {
    expect(() => parseTwcPollen({})).toThrow();
    expect(() => parseTwcPollen(null)).toThrow();
    expect(() => parseTwcPollen({ validTimeLocal: [] })).toThrow();
  });
});

describe('pollen availability + cache', () => {
  it('CONUS box', () => {
    expect(isConus(39.7047, -105.0814)).toBe(true); // Lakewood CO
    expect(isConus(51.5074, -0.1278)).toBe(false); // London
    expect(isConus(61.2181, -149.9003)).toBe(false); // Anchorage
    expect(isConus(21.3099, -157.8581)).toBe(false); // Honolulu
  });
  it('unavailable reasons', () => {
    expect(pollenUnavailableReason(false, 39.7, -105.08)).toBe('not-configured');
    expect(pollenUnavailableReason(true, 51.5, -0.12)).toBe('outside-conus');
    expect(pollenUnavailableReason(true, 39.7, -105.08)).toBeNull();
  });
  it('cache fresh only same UTC day', () => {
    const morning = Date.UTC(2026, 11, 23, 6, 0);
    expect(pollenCacheFresh(morning, Date.UTC(2026, 11, 23, 23, 0))).toBe(true);
    expect(pollenCacheFresh(morning, Date.UTC(2026, 11, 24, 1, 0))).toBe(false);
  });
});
