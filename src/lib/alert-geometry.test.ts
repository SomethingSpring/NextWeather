import { describe, expect, it } from 'vitest';
import {
  MAX_GEOMETRY_POINTS,
  alertsToFeatureCollection,
  isZoneRef,
  mergeZoneGeometries,
  parseZoneRefs,
  sanitizeAlertGeometry,
  severityColor,
  shapedSeverities,
} from './alert-geometry';
import { mapNswwsFeature } from './uk-alerts';

const SQUARE = [
  [-78.1, 37.9],
  [-78.0, 37.9],
  [-78.0, 38.0],
  [-78.1, 38.0],
  [-78.1, 37.9],
];

describe('sanitizeAlertGeometry', () => {
  it('keeps a valid Polygon and rounds coordinates', () => {
    const g = sanitizeAlertGeometry({
      type: 'Polygon',
      coordinates: [[[-78.123456789, 37.9], [-78.0, 37.9], [-78.0, 38.0], [-78.123456789, 37.9]]],
    });
    expect(g?.type).toBe('Polygon');
    if (g?.type === 'Polygon') expect(g.coordinates[0][0]).toEqual([-78.12346, 37.9]);
  });

  it('closes an open ring', () => {
    const g = sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE.slice(0, 4)] });
    if (g?.type === 'Polygon') {
      const ring = g.coordinates[0];
      expect(ring[ring.length - 1]).toEqual(ring[0]);
      expect(ring).toHaveLength(5);
    } else throw new Error('expected Polygon');
  });

  it('returns null for zone alerts (null geometry) and junk', () => {
    expect(sanitizeAlertGeometry(null)).toBeNull();
    expect(sanitizeAlertGeometry(undefined)).toBeNull();
    expect(sanitizeAlertGeometry({ type: 'Point', coordinates: [-78, 38] })).toBeNull();
    expect(sanitizeAlertGeometry({ type: 'Polygon', coordinates: 'nope' })).toBeNull();
    expect(sanitizeAlertGeometry({ type: 'Polygon', coordinates: [[[999, 999]]] })).toBeNull();
  });

  it('keeps MultiPolygon and drops invalid members', () => {
    const g = sanitizeAlertGeometry({
      type: 'MultiPolygon',
      coordinates: [[SQUARE], [[[0, 0]]], [SQUARE]],
    });
    expect(g?.type).toBe('MultiPolygon');
    if (g?.type === 'MultiPolygon') expect(g.coordinates).toHaveLength(2);
  });

  it('caps oversized NSWWS-style polygons by decimation', () => {
    const ring: number[][] = [];
    for (let i = 0; i < 20000; i++) {
      const t = (i / 20000) * Math.PI * 2;
      ring.push([-0.13 + Math.cos(t), 51.51 + Math.sin(t)]);
    }
    ring.push([...ring[0]]);
    const g = sanitizeAlertGeometry({ type: 'Polygon', coordinates: [ring] });
    if (g?.type !== 'Polygon') throw new Error('expected Polygon');
    const total = g.coordinates.reduce((s, r) => s + r.length, 0);
    expect(total).toBeLessThanOrEqual(MAX_GEOMETRY_POINTS);
    const out = g.coordinates[0];
    expect(out[out.length - 1]).toEqual(out[0]); // still closed
    expect(out.length).toBeGreaterThan(100); // still a faithful outline
  });
});

describe('severity colors + feature collection', () => {
  const alerts = [
    { id: 'a', event: 'Tornado Warning', severity: 'Extreme', geometry: sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] }) },
    { id: 'b', event: 'Flood Warning', severity: 'Severe', geometry: sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] }) },
    { id: 'c', event: 'Wind Advisory', severity: 'Moderate', geometry: null },
    { id: 'd', event: 'Odd', severity: 'Whatever', geometry: sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] }) },
  ];

  it('maps severity to the banner colors', () => {
    expect(severityColor('Extreme')).toBe('#ef4444');
    expect(severityColor('Severe')).toBe('#f97316');
    expect(severityColor('Moderate')).toBe('#facc15');
    expect(severityColor('Minor')).toBe('#38bdf8');
    expect(severityColor('Whatever')).toBe('#94a3b8');
  });

  it('only shaped alerts become features, with id/event/color props', () => {
    const fc = alertsToFeatureCollection(alerts);
    expect(fc.features.map((f) => f.properties.id)).toEqual(['a', 'b', 'd']);
    expect(fc.features[0].properties).toMatchObject({
      event: 'Tornado Warning',
      severity: 'Extreme',
      color: '#ef4444',
    });
    expect(fc.features[2].properties.color).toBe('#94a3b8');
  });

  it('legend severities are shaped-only, most severe first', () => {
    expect(shapedSeverities(alerts)).toEqual(['Extreme', 'Severe', 'Unknown']);
    expect(shapedSeverities([])).toEqual([]);
  });
});

describe('NWS zone refs + merged area shapes', () => {
  it('parses affectedZones URLs, pinning host and validating refs', () => {
    expect(
      parseZoneRefs([
        'https://api.weather.gov/zones/forecast/PAZ106',
        'https://api.weather.gov/zones/county/PAC029',
        'https://api.weather.gov/zones/forecast/PAZ106', // dupe
        'https://evil.example/zones/forecast/PAZ106',
        'http://api.weather.gov/zones/forecast/PAZ105',
        'https://api.weather.gov/zones/forecast/../../etc',
        'https://api.weather.gov/zones/whatever/PAZ106',
        'not a url',
        42,
      ]),
    ).toEqual(['forecast/PAZ106', 'county/PAC029']);
    expect(parseZoneRefs(undefined)).toEqual([]);
    expect(isZoneRef('fire/PAZ106')).toBe(true);
    expect(isZoneRef('forecast/paz106')).toBe(false);
    expect(isZoneRef('forecast/PAZ106/extra')).toBe(false);
  });

  it('merges zone geometries into one capped MultiPolygon', () => {
    const zone = sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] });
    const merged = mergeZoneGeometries([zone, null, zone, undefined]);
    expect(merged?.type).toBe('MultiPolygon');
    if (merged?.type === 'MultiPolygon') expect(merged.coordinates).toHaveLength(2);
    expect(mergeZoneGeometries([null, undefined])).toBeNull();
    expect(mergeZoneGeometries([])).toBeNull();
  });

  it('area alerts become kind=zone features; polygons win over zones', () => {
    const zone = mergeZoneGeometries([
      sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] }),
    ]);
    const fc = alertsToFeatureCollection([
      { id: 'w', event: 'Flood Watch', severity: 'Severe', geometry: null, zoneGeometry: zone },
      {
        id: 'p',
        event: 'Flood Warning',
        severity: 'Severe',
        geometry: sanitizeAlertGeometry({ type: 'Polygon', coordinates: [SQUARE] }),
        zoneGeometry: zone,
      },
      { id: 'n', event: 'Wind Advisory', severity: 'Moderate', geometry: null, zoneGeometry: null },
    ]);
    expect(fc.features.map((f) => [f.properties.id, f.properties.kind])).toEqual([
      ['w', 'zone'],
      ['p', 'polygon'],
    ]);
    expect(
      shapedSeverities([
        { id: 'w', event: 'Flood Watch', severity: 'Severe', geometry: null, zoneGeometry: zone },
      ]),
    ).toEqual(['Severe']);
  });
});

describe('NSWWS geometry passthrough', () => {
  it('mapNswwsFeature retains the warning polygon', () => {
    const alert = mapNswwsFeature({
      properties: { warningId: 'w1', warningLevel: 'amber', weatherType: ['rain'] },
      geometry: { type: 'Polygon', coordinates: [SQUARE] },
    });
    expect(alert?.severity).toBe('Severe');
    expect(alert?.geometry?.type).toBe('Polygon');
  });

  it('geometry-less NSWWS feature stays shape-free', () => {
    const alert = mapNswwsFeature({
      properties: { warningId: 'w2', warningLevel: 'yellow', weatherType: ['wind'] },
      geometry: null,
    });
    expect(alert?.geometry).toBeNull();
  });
});
