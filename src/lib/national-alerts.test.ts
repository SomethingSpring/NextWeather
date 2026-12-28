import { describe, expect, it } from 'vitest';
import { mapNationalNwsAlerts, normalizeSeverity } from './national-alerts';
import { simplifyAlertGeometry, type AlertGeometry } from './alert-geometry';
import { allAlertsFromNswwsGeoJson } from './uk-alerts';

const feature = (over: Record<string, unknown> = {}) => ({
  id: 'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.test',
  geometry: null,
  properties: {
    event: 'Flood Watch',
    headline: 'Flood Watch issued',
    severity: 'Severe',
    urgency: 'Future',
    certainty: 'Possible',
    expires: '2026-12-29T00:00:00-05:00',
    ends: '2026-12-29T00:00:00-05:00',
    onset: '2026-12-28T12:00:00-05:00',
    areaDesc: 'Berks, PA',
    description: 'LONG TEXT THAT MUST NOT SHIP NATIONALLY',
    instruction: 'Turn around',
    senderName: 'NWS Mount Holly NJ',
    affectedZones: [
      'https://api.weather.gov/zones/forecast/PAZ106',
      'https://api.weather.gov/zones/county/PAC011',
      'https://evil.example/zones/forecast/PAZ106',
    ],
  },
  ...over,
});

describe('mapNationalNwsAlerts', () => {
  it('slims alerts, drops full text, collects unique zone refs', () => {
    const { alerts, zoneRefs } = mapNationalNwsAlerts({
      features: [feature(), feature({ id: 'https://api.weather.gov/alerts/urn:oid:2' })],
    });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].description).toBe('');
    expect(alerts[0].instruction).toBeNull();
    expect(alerts[0].zoneRefs).toEqual(['forecast/PAZ106', 'county/PAC011']);
    expect(zoneRefs.sort()).toEqual(['county/PAC011', 'forecast/PAZ106']);
  });

  it('keeps simplified warning polygons and skips junk features', () => {
    const ring = Array.from({ length: 500 }, (_, i) => [
      -78 + Math.cos((i / 500) * Math.PI * 2) * 0.5,
      38 + Math.sin((i / 500) * Math.PI * 2) * 0.5,
    ]);
    ring.push(ring[0]);
    const { alerts, zoneRefs } = mapNationalNwsAlerts({
      features: [
        feature({ geometry: { type: 'Polygon', coordinates: [ring] } }),
        { id: 'x', properties: {} },
        null,
      ],
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].geometry?.type).toBe('Polygon');
    expect(alerts[0].zoneRefs).toEqual([]);
    expect(zoneRefs).toEqual([]);
    if (alerts[0].geometry?.type === 'Polygon') {
      expect(alerts[0].geometry.coordinates[0].length).toBeLessThan(200);
    }
  });

  it('throws on malformed payloads', () => {
    expect(() => mapNationalNwsAlerts({})).toThrow();
    expect(() => mapNationalNwsAlerts(null)).toThrow();
  });
});

describe('simplifyAlertGeometry', () => {
  it('collapses near-collinear points, rounds to 3dp, keeps closure', () => {
    const ring: number[][] = [];
    for (let i = 0; i <= 100; i++) ring.push([-100 + i * 0.01, 40.00001 * (1 + i / 100000)]);
    ring.push([-99, 41], [-100, 41], [-100, 40]);
    const g: AlertGeometry = { type: 'Polygon', coordinates: [ring] };
    const out = simplifyAlertGeometry(g, 0.03, 120);
    expect(out.type).toBe('Polygon');
    if (out.type === 'Polygon') {
      const r = out.coordinates[0];
      expect(r.length).toBeLessThan(10);
      expect(r[r.length - 1]).toEqual(r[0]);
      expect(r[0]).toEqual([-100, 40]);
    }
  });
});

describe('allAlertsFromNswwsGeoJson', () => {
  it('maps every warning regardless of point, drops cancelled', () => {
    const square = [[[-3, 53], [-2, 53], [-2, 54], [-3, 54], [-3, 53]]];
    const alerts = allAlertsFromNswwsGeoJson({
      type: 'FeatureCollection',
      features: [
        {
          geometry: { type: 'Polygon', coordinates: square },
          properties: { warningLevel: 'amber', weatherType: ['rain'], warningId: 'a1' },
        },
        {
          geometry: { type: 'Polygon', coordinates: square },
          properties: { warningLevel: 'yellow', warningStatus: 'CANCELLED', warningId: 'a2' },
        },
      ],
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('Severe');
    expect(alerts[0].geometry?.type).toBe('Polygon');
  });
});

describe('normalizeSeverity', () => {
  it('passes known severities, buckets the rest', () => {
    expect(normalizeSeverity('Extreme')).toBe('Extreme');
    expect(normalizeSeverity('banana')).toBe('Unknown');
  });
});
