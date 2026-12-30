import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { parseCoords } from './index';
import { sanitizeName } from '../src/lib/history';

// Minimal D1/AI/assets mocks: statements answer by SQL shape.
function mockEnv(aiResponse: string) {
  const statement = (sql: string) => ({
    bind: () => statement(sql),
    first: async () => {
      if (sql.includes('FROM locations')) {
        return {
          id: 1,
          grid_key: '39.70,-105.08',
          display_name: 'Lakewood, CO',
          aliases: '[]',
          timezone: 'America/Denver',
        };
      }
      if (sql.includes('ai_usage')) return { calls: 1 };
      return null;
    },
    all: async () => ({ results: [] }),
    run: async () => ({}),
  });
  return {
    ASSETS: {
      fetch: async () =>
        new Response('<html>shell</html>', { headers: { 'content-type': 'text/html' } }),
    },
    DB: { prepare: statement, batch: async () => [] },
    AI: { run: async () => ({ response: aiResponse }) },
  } as never;
}

const req = (path: string, init?: RequestInit) =>
  new Request(`https://nextweather.example${path}`, init);

afterEach(() => vi.restoreAllMocks());

describe('parseCoords', () => {
  it('requires both coords, in range, and rounds to 2dp', () => {
    expect(parseCoords(new URL('https://x/api/history'))).toBeNull();
    expect(parseCoords(new URL('https://x/api/history?lat=&lon=0'))).toBeNull();
    expect(parseCoords(new URL('https://x/api/history?lat=91&lon=0'))).toBeNull();
    expect(parseCoords(new URL('https://x/api/history?lat=abc&lon=0'))).toBeNull();
    expect(parseCoords(new URL('https://x/api/history?lat=39.70471234&lon=-105.08141234'))).toEqual({
      lat: 39.7,
      lon: -105.08,
    });
  });
});

describe('sanitizeName', () => {
  it('strips markup/control chars and caps length', () => {
    expect(sanitizeName('  <b>Lakewood</b>\n CO ')).toBe('b Lakewood /b CO');
    expect(sanitizeName('x'.repeat(200))!.length).toBe(80);
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName(null)).toBeNull();
  });
});

describe('worker fetch handler', () => {
  it('health carries security headers', async () => {
    const res = await worker.fetch(req('/api/health'), mockEnv(''));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=');
  });

  it('missing/invalid coords are 400, never a 0,0 location', async () => {
    for (const path of ['/api/history', '/api/summary?lat=999&lon=0', '/api/pollen?lat=1']) {
      const res = await worker.fetch(req(path), mockEnv(''));
      expect(res.status).toBe(400);
    }
  });

  it('non-GET API calls are 405', async () => {
    const res = await worker.fetch(req('/api/health', { method: 'POST' }), mockEnv(''));
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
  });

  it('missing asset paths are real 404s, client routes keep SPA shell', async () => {
    const missing = await worker.fetch(req('/icons/nope.png'), mockEnv(''));
    expect(missing.status).toBe(404);
    const route = await worker.fetch(req('/privacy'), mockEnv(''));
    expect(route.status).toBe(200);
    expect(route.headers.get('content-type')).toContain('text/html');
  });

  it('alert-summary refuses non-NWS hosts without fetching them', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await worker.fetch(
      req('/api/alert-summary?source=nws&id=' + encodeURIComponent('https://evil.example/alerts/urn:oid:1.2.3')),
      mockEnv(''),
    );
    const body = (await res.json()) as { summary: string | null };
    expect(body.summary).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('zones rejects invalid refs without fetching, caps count', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    for (const path of [
      '/api/zones',
      '/api/zones?ids=' + encodeURIComponent('https://evil.example/zones/forecast/PAZ106'),
      '/api/zones?ids=forecast/../../etc',
      '/api/zones?ids=' +
        Array.from({ length: 81 }, (_, i) => `forecast/PAZ${100 + i}`).join(','),
    ]) {
      const res = await worker.fetch(req(path), mockEnv(''));
      expect(res.status).toBe(400);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('zones fetches pinned NWS geometry and sanitizes it', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            geometry: {
              type: 'Polygon',
              coordinates: [[[-75.7, 39.9], [-75.5, 39.9], [-75.5, 40.1], [-75.7, 39.9]]],
            },
          }),
          { headers: { 'content-type': 'application/geo+json' } },
        ),
    );
    const res = await worker.fetch(
      req('/api/zones?ids=' + encodeURIComponent('forecast/PAZ106,county/PAC029')),
      mockEnv(''),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('max-age=86400');
    const body = (await res.json()) as { zones: Record<string, { type: string } | null> };
    expect(body.zones['forecast/PAZ106']?.type).toBe('Polygon');
    expect(body.zones['county/PAC029']?.type).toBe('Polygon');
    for (const call of fetchSpy.mock.calls) {
      expect(String(call[0])).toMatch(/^https:\/\/api\.weather\.gov\/zones\/(forecast|county)\//);
    }
  });

  it('alerts-national builds slim payload with deduped simplified zones', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === 'https://api.weather.gov/alerts/active') {
        return new Response(
          JSON.stringify({
            features: [
              {
                id: 'https://api.weather.gov/alerts/urn:oid:1',
                geometry: null,
                properties: {
                  event: 'Flood Watch',
                  severity: 'Severe',
                  areaDesc: 'Berks, PA',
                  description: 'long text',
                  affectedZones: ['https://api.weather.gov/zones/forecast/PAZ106'],
                },
              },
            ],
          }),
          { headers: { 'content-type': 'application/geo+json' } },
        );
      }
      return new Response(
        JSON.stringify({
          geometry: {
            type: 'Polygon',
            coordinates: [[[-75.7, 39.9], [-75.5, 39.9], [-75.5, 40.1], [-75.7, 39.9]]],
          },
        }),
        { headers: { 'content-type': 'application/geo+json' } },
      );
    });
    const bad = await worker.fetch(req('/api/alerts-national?region=xx'), mockEnv(''));
    expect(bad.status).toBe(400);
    const res = await worker.fetch(req('/api/alerts-national?region=us'), mockEnv(''));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('max-age=300');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const body = (await res.json()) as {
      count: number;
      alerts: Array<{ description: string; zoneRefs: string[] }>;
      zones: Record<string, { type: string }>;
    };
    expect(body.count).toBe(1);
    expect(body.alerts[0].description).toBe('');
    expect(body.alerts[0].zoneRefs).toEqual(['forecast/PAZ106']);
    expect(body.zones['forecast/PAZ106']?.type).toBe('Polygon');
    for (const call of fetchSpy.mock.calls) {
      expect(String(call[0])).toMatch(/^https:\/\/api\.weather\.gov\//);
    }
  });

  it('/api/alert returns full original text for a hex-hash id', async () => {
    const id =
      'https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.b625d7864517cfc2b170cb2a46e5869f831fb7b3.001.1';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      expect(String(input)).toBe(id);
      return new Response(
        JSON.stringify({
          id,
          geometry: null,
          properties: {
            event: 'Flood Watch',
            severity: 'Severe',
            description: '* WHAT...Flooding caused by excessive rainfall.',
            instruction: 'Monitor later forecasts.',
            affectedZones: ['https://api.weather.gov/zones/forecast/PAZ106'],
          },
        }),
        { headers: { 'content-type': 'application/geo+json' } },
      );
    });
    const bad = await worker.fetch(req('/api/alert?id=' + encodeURIComponent('https://evil.example/x')), mockEnv(''));
    expect(bad.status).toBe(400);
    const res = await worker.fetch(req('/api/alert?id=' + encodeURIComponent(id)), mockEnv(''));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { alert: { description: string; instruction: string } };
    expect(body.alert.description).toContain('WHAT');
    expect(body.alert.instruction).toContain('Monitor');
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('hero summary with invented numbers falls back after retry', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          timezone: 'America/Denver',
          current: {
            time: '2026-12-28T12:00',
            temperature_2m: 40,
            apparent_temperature: 35,
            weather_code: 0,
            wind_speed_10m: 5,
            wind_gusts_10m: 9,
          },
          hourly: {
            time: ['2026-12-28T12:00'],
            temperature_2m: [40],
            precipitation_probability: [0],
            precipitation: [0],
            snowfall: [0],
            weather_code: [0],
            wind_gusts_10m: [9],
          },
          daily: {
            temperature_2m_max: [45, 46],
            temperature_2m_min: [25, 26],
            precipitation_sum: [0, 0],
            snowfall_sum: [0, 0],
            precipitation_probability_max: [0, 0],
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    const res = await worker.fetch(
      req('/api/summary?lat=39.70471234&lon=-105.08141234&name=Lakewood'),
      mockEnv('It is 99 degrees and will reach 150 degrees later today for sure.'),
    );
    const body = (await res.json()) as { summary: string | null; fallback?: boolean };
    expect(body.summary).toBeNull();
    expect(body.fallback).toBe(true);
  });
});
