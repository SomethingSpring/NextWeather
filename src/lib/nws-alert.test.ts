import { describe, expect, it } from 'vitest';
import { nwsAlertUrl, parseNwsAlertFeature } from './nws-alert';

// Real live id shapes observed 2026-12-30 in /api/alerts-national.
// The hex-hash segment is what the old [0-9.]+ validator rejected.
const HEX_ID =
  'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.b625d7864517cfc2b170cb2a46e5869f831fb7b3.001.1';
const KEEPALIVE_ID =
  'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0-KEEPALIVE-52013';

describe('nwsAlertUrl', () => {
  it('accepts real hex-hash and keepalive alert ids', () => {
    expect(nwsAlertUrl(HEX_ID)).toBe(HEX_ID);
    expect(nwsAlertUrl(KEEPALIVE_ID)).toBe(KEEPALIVE_ID);
    expect(nwsAlertUrl('urn:oid:2.49.0.1.840.0.abc123.002.1')).toBe(
      'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.abc123.002.1',
    );
  });

  it('rejects other hosts, traversal, and junk', () => {
    expect(nwsAlertUrl('https://evil.example/alerts/urn:oid:1')).toBeNull();
    expect(nwsAlertUrl('https://api.weather.gov/alerts/../zones/forecast/PAZ106')).toBeNull();
    expect(nwsAlertUrl('https://api.weather.gov/zones/forecast/PAZ106')).toBeNull();
    expect(nwsAlertUrl('urn:oid:')).toBeNull();
    expect(nwsAlertUrl('not an id')).toBeNull();
    expect(nwsAlertUrl('')).toBeNull();
  });
});

describe('parseNwsAlertFeature', () => {
  it('keeps full original text, parameters, and zone refs', () => {
    const alert = parseNwsAlertFeature({
      id: HEX_ID,
      geometry: null,
      properties: {
        event: 'Flood Watch',
        headline: 'Flood Watch issued',
        severity: 'Severe',
        description: '* WHAT...Flooding caused by excessive rainfall.',
        instruction: 'Monitor later forecasts.',
        areaDesc: 'Berks, PA',
        senderName: 'NWS Mount Holly NJ',
        parameters: { BLOCKCHANNEL: ['EAS'] },
        affectedZones: ['https://api.weather.gov/zones/forecast/PAZ106'],
      },
    });
    expect(alert?.description).toContain('WHAT');
    expect(alert?.instruction).toBe('Monitor later forecasts.');
    expect(alert?.zoneRefs).toEqual(['forecast/PAZ106']);
    expect(alert?.parameters).toEqual({ BLOCKCHANNEL: ['EAS'] });
  });

  it('returns null without an event', () => {
    expect(parseNwsAlertFeature({ properties: {} })).toBeNull();
    expect(parseNwsAlertFeature(null)).toBeNull();
  });
});
