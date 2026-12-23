import { describe, expect, it } from 'vitest';
import { isUkCoords, parseMetOfficeRss, parseMetOfficeValid, regionForCoords, severityForLevel } from './uk-alerts';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Met Office warnings for London &amp; South East England</title>
<item>
<title>Yellow warning of rain affecting London &amp; South East England</title>
<description>Heavy rain may lead to some flooding and disruption to travel. Valid from 1200 Fri 02 Jan to 2359 Fri 02 Jan</description>
<link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings</link>
<pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate>
</item>
<item>
<title>Amber warning of wind affecting London &amp; South East England</title>
<description><![CDATA[Damaging gusts likely. Valid from 0600 Sat 03 Jan 2026 to 1800 Sat 03 Jan 2026]]></description>
<link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings</link>
<pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate>
</item>
</channel></rss>`;

describe('UK coords + region mapping', () => {
  it('London maps to se, Edinburgh to dg, Belfast to ni, Cardiff to wl', () => {
    expect(regionForCoords(51.5074, -0.1278)?.code).toBe('se');
    expect(regionForCoords(55.9533, -3.1883)?.code).toBe('dg');
    expect(regionForCoords(54.5973, -5.9301)?.code).toBe('ni');
    expect(regionForCoords(51.4816, -3.1791)?.code).toBe('wl');
    expect(regionForCoords(53.4808, -2.2426)?.code).toBe('nw');
    expect(regionForCoords(60.15, -1.15)?.code).toBe('os');
  });
  it('excludes Dublin and non-UK', () => {
    expect(isUkCoords(53.3498, -6.2603)).toBe(false);
    expect(isUkCoords(39.7047, -105.0814)).toBe(false);
    expect(regionForCoords(48.8566, 2.3522)).toBeNull();
  });
});

describe('Met Office RSS parsing', () => {
  it('parses level, type, severity, valid period', () => {
    const alerts = parseMetOfficeRss(RSS, { code: 'se', name: 'London & South East England' });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].event).toBe('Yellow warning of rain');
    expect(alerts[0].severity).toBe('Moderate');
    expect(alerts[0].areaDesc).toContain('(region)');
    expect(alerts[0].ends).toContain('T23:59');
    expect(alerts[1].event).toBe('Amber warning of wind');
    expect(alerts[1].severity).toBe('Severe');
    expect(alerts[1].senderName).toBe('Met Office');
  });
  it('empty feed parses to no alerts', () => {
    expect(parseMetOfficeRss('<rss><channel></channel></rss>', { code: 'UK', name: 'UK' })).toEqual([]);
  });
  it('severity mapping', () => {
    expect(severityForLevel('red')).toBe('Extreme');
    expect(severityForLevel('amber')).toBe('Severe');
    expect(severityForLevel('yellow')).toBe('Moderate');
  });
  it('valid-to without year rolls to next year when past', () => {
    const iso = parseMetOfficeValid('Valid from 1200 Thu 01 Jan to 2359 Thu 01 Jan', 'to', new Date('2026-12-23T00:00:00Z'));
    expect(iso?.startsWith('2027-01-01')).toBe(true);
  });
});

// ---- NSWWS polygon feed fixtures ----
// Synthetic warning polygon around London with a hole over the City.
import {
  alertsFromNswwsGeoJson,
  geometryContainsPoint,
  mapNswwsFeature,
  parseNswwsRelatedLink,
  ukFeedSource,
} from './uk-alerts';

const LONDON = { lat: 51.5074, lon: -0.1278 };
const HOLE_POINT = { lat: 51.515, lon: -0.09 }; // inside the hole below
const EDINBURGH = { lat: 55.9533, lon: -3.1883 };

const NSWWS_FC = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        warningId: 'test-warning-1',
        warningLevel: 'AMBER',
        weatherType: ['RAIN'],
        warningStatus: 'ISSUED',
        warningHeadline: 'Heavy rain may lead to flooding',
        warningFurtherDetails: 'Persistent heavy rain through Thursday.',
        whatToExpect: ['Flooding of homes and businesses', 'Difficult driving conditions'],
        validFromDate: '2026-12-24T06:00:00Z',
        validToDate: '2026-12-24T23:59:59Z',
        affectedAreas: [{ regionName: 'London & South East England', regionCode: 'SE', subRegions: ['Greater London'] }],
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-0.6, 51.2],
              [0.3, 51.2],
              [0.3, 51.8],
              [-0.6, 51.8],
              [-0.6, 51.2],
            ],
            [
              [-0.11, 51.5],
              [-0.07, 51.5],
              [-0.07, 51.53],
              [-0.11, 51.53],
              [-0.11, 51.5],
            ],
          ],
        ],
      },
    },
    {
      type: 'Feature',
      properties: {
        warningId: 'test-warning-cancelled',
        warningLevel: 'RED',
        weatherType: ['WIND'],
        warningStatus: 'CANCELLED',
        warningHeadline: 'Cancelled warning',
        validFromDate: '2026-12-24T00:00:00Z',
        validToDate: '2026-12-25T00:00:00Z',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-1, 51],
            [1, 51],
            [1, 52],
            [-1, 52],
            [-1, 51],
          ],
        ],
      },
    },
  ],
};

describe('NSWWS point-in-polygon', () => {
  const geom = NSWWS_FC.features[0].geometry;
  it('inside, outside, and hole', () => {
    expect(geometryContainsPoint(geom, LONDON.lat, LONDON.lon)).toBe(true);
    expect(geometryContainsPoint(geom, EDINBURGH.lat, EDINBURGH.lon)).toBe(false);
    expect(geometryContainsPoint(geom, HOLE_POINT.lat, HOLE_POINT.lon)).toBe(false);
  });
  it('null/missing geometry never matches', () => {
    expect(geometryContainsPoint(null, LONDON.lat, LONDON.lon)).toBe(false);
    expect(geometryContainsPoint({ type: 'Point', coordinates: [-0.1278, 51.5074] }, LONDON.lat, LONDON.lon)).toBe(false);
  });
});

describe('NSWWS GeoJSON mapping', () => {
  it('London gets the amber rain warning with precise area wording', () => {
    const alerts = alertsFromNswwsGeoJson(NSWWS_FC, LONDON.lat, LONDON.lon);
    expect(alerts).toHaveLength(1); // cancelled red filtered out
    expect(alerts[0].event).toBe('Amber warning of rain');
    expect(alerts[0].severity).toBe('Severe');
    expect(alerts[0].headline).toBe('Heavy rain may lead to flooding');
    expect(alerts[0].areaDesc).toBe('Greater London (warning area)');
    expect(alerts[0].onset).toBe('2026-12-24T06:00:00Z');
    expect(alerts[0].ends).toBe('2026-12-24T23:59:59Z');
    expect(alerts[0].instruction).toContain('What to expect:');
    expect(alerts[0].senderName).toBe('Met Office (NSWWS)');
  });
  it('outside point and empty collection get no alerts', () => {
    expect(alertsFromNswwsGeoJson(NSWWS_FC, EDINBURGH.lat, EDINBURGH.lon)).toEqual([]);
    expect(alertsFromNswwsGeoJson({ type: 'FeatureCollection', features: [] }, LONDON.lat, LONDON.lon)).toEqual([]);
  });
  it('malformed collection throws so Worker falls back to RSS', () => {
    expect(() => alertsFromNswwsGeoJson({ nope: true }, LONDON.lat, LONDON.lon)).toThrow();
    expect(() => alertsFromNswwsGeoJson(null, LONDON.lat, LONDON.lon)).toThrow();
  });
  it('defensive property variants still map', () => {
    const alert = mapNswwsFeature({
      properties: {
        level: 'Yellow',
        weatherType: 'EXTREME_HEAT',
        headline: 'Hot weather expected',
        description: 'Temperatures reaching 32C.',
        validFrom: '2027-07-01T09:00:00Z',
        validTo: '2027-07-01T21:00:00Z',
        affectedAreas: ['South East England'],
      },
      geometry: null,
    });
    expect(alert?.event).toBe('Yellow warning of extreme heat');
    expect(alert?.severity).toBe('Moderate');
    expect(alert?.areaDesc).toBe('South East England (warning area)');
    expect(alert?.description).toBe('Temperatures reaching 32C.');
  });
});

describe('NSWWS Atom feed + source selection', () => {
  it('extracts rel=related snapshot link, ignoring entry links', () => {
    const atom = `<?xml version="1.0"?><feed>
      <link rel="self" href="https://data.hub.api.metoffice.gov.uk/nswws/v1.1/objects/feed"/>
      <link href="https://data.hub.api.metoffice.gov.uk/nswws/v1.1/objects/issued/abc-123/" rel="related"/>
      <entry><link rel="alternate" href="https://example.com/x"/></entry>
    </feed>`;
    expect(parseNswwsRelatedLink(atom)).toBe(
      'https://data.hub.api.metoffice.gov.uk/nswws/v1.1/objects/issued/abc-123/',
    );
    expect(parseNswwsRelatedLink('<feed></feed>')).toBeNull();
  });
  it('fallback selection: nswws only with key and success', () => {
    expect(ukFeedSource(true, true)).toBe('nswws');
    expect(ukFeedSource(true, false)).toBe('rss');
    expect(ukFeedSource(false, true)).toBe('rss');
    expect(ukFeedSource(false, false)).toBe('rss');
  });
});
