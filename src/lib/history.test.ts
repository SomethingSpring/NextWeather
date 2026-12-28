import { describe, expect, it } from 'vitest';
import {
  canonicalLocation,
  historyStats,
  mergeNames,
  missingRanges,
  summaryCacheKey,
} from './history';

describe('canonicalLocation identity', () => {
  it('same-name different-place are different locations', () => {
    // Springfield, CO vs Springfield, IL; Lakewood, CO vs Lakewood, OH
    expect(canonicalLocation(37.4, -102.62).gridKey).not.toBe(
      canonicalLocation(39.78, -89.65).gridKey,
    );
    expect(canonicalLocation(39.7047, -105.0814).gridKey).not.toBe(
      canonicalLocation(41.48, -81.8).gridKey,
    );
  });

  it('nearby coords in one grid cell are the same location', () => {
    expect(canonicalLocation(39.7047, -105.0814).gridKey).toBe('39.70,-105.08');
    expect(canonicalLocation(39.7012, -105.0839).gridKey).toBe('39.70,-105.08');
  });

  it('keeps only grid coords and cell bounds, never exact coords', () => {
    const c = canonicalLocation(39.7047, -105.0814);
    expect(c.gridLat).toBe(39.7);
    expect(c.gridLon).toBe(-105.08);
    expect(c).not.toHaveProperty('exactLat');
    expect(c.cellMinLat).toBeCloseTo(39.695);
    expect(c.cellMaxLat).toBeCloseTo(39.705);
    expect(c.cellMinLon).toBeCloseTo(-105.085);
    expect(c.cellMaxLon).toBeCloseTo(-105.075);
  });

  it('rejects invalid coords and normalizes -0', () => {
    expect(() => canonicalLocation(91, 0)).toThrow();
    expect(() => canonicalLocation(0, 181)).toThrow();
    expect(canonicalLocation(-0.001, 0.001).gridKey).toBe('0.00,0.00');
  });
});

describe('mergeNames', () => {
  it('first established name wins; later callers cannot rename a location', () => {
    let m = mergeNames(null, [], 'Lakewood, CO');
    m = mergeNames(m.displayName, m.aliases, 'Lakewood');
    expect(m.displayName).toBe('Lakewood, CO');
    expect(m.aliases).toEqual(['Lakewood', 'Lakewood, CO']);
    m = mergeNames(m.displayName, m.aliases, 'A much longer defaced name that would have won before');
    expect(m.displayName).toBe('Lakewood, CO');
  });

  it('sanitizes and caps names and aliases', () => {
    const m = mergeNames(null, [], '  <script>alert(1)</script> ' + 'x'.repeat(200));
    expect(m.displayName).not.toContain('<');
    expect(m.displayName!.length).toBeLessThanOrEqual(80);
    let capped = mergeNames('A', [], null);
    for (let i = 0; i < 20; i++) capped = mergeNames(capped.displayName, capped.aliases, `Name ${i}`);
    expect(capped.aliases.length).toBeLessThanOrEqual(8);
    expect(mergeNames(null, [], '   ')).toEqual({ displayName: null, aliases: [] });
  });
});

describe('missingRanges', () => {
  it('finds contiguous gaps only', () => {
    const existing = new Set(['2026-12-01', '2026-12-02', '2026-12-05']);
    expect(missingRanges(existing, '2026-12-01', '2026-12-07')).toEqual([
      { start: '2026-12-03', end: '2026-12-04' },
      { start: '2026-12-06', end: '2026-12-07' },
    ]);
    expect(missingRanges(existing, '2026-12-01', '2026-12-02')).toEqual([]);
  });
});

describe('historyStats', () => {
  it('aggregates records and totals', () => {
    const s = historyStats([
      { date: '2026-12-01', tmaxF: 50, tminF: 30, tmeanF: 40, precipIn: 0, snowfallIn: 0, windMaxMph: 10, weatherCode: 0 },
      { date: '2026-12-02', tmaxF: 62, tminF: 28, tmeanF: 45, precipIn: 0.2, snowfallIn: 1.5, windMaxMph: 20, weatherCode: 71 },
      { date: '2026-12-03', tmaxF: 44, tminF: 12, tmeanF: 28, precipIn: 0.05, snowfallIn: 0.5, windMaxMph: 15, weatherCode: 73 },
    ]);
    expect(s.recordHigh).toEqual({ date: '2026-12-02', value: 62 });
    expect(s.recordLow).toEqual({ date: '2026-12-03', value: 12 });
    expect(s.totalPrecipIn).toBe(0.25);
    expect(s.totalSnowIn).toBe(2);
    expect(s.wetDays).toBe(2);
  });
});

describe('summaryCacheKey', () => {
  it('stable for same facts+hour, changes with facts or hour', () => {
    const t = Date.parse('2026-12-22T19:15:00Z');
    expect(summaryCacheKey('{"a":1}', t)).toBe(summaryCacheKey('{"a":1}', t + 60000));
    expect(summaryCacheKey('{"a":2}', t)).not.toBe(summaryCacheKey('{"a":1}', t));
    expect(summaryCacheKey('{"a":1}', t + 3600000)).not.toBe(summaryCacheKey('{"a":1}', t));
  });
});
