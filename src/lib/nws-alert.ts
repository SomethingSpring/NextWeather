// NWS alert id handling, shared by client and Worker.
//
// Real alert ids are NOT numeric OIDs. Live examples (2026-12-30):
//   https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.b625d786...fb7b3.001.1
//   https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0-KEEPALIVE-52013
// The segment after 840.0 is a hex hash (or a word like KEEPALIVE).
// An earlier [0-9.]+ validator rejected 728/728 live alerts, which is
// why National-view detail always showed "full text could not be
// loaded" and Granite alert summaries silently fell back.
import type { WeatherAlert } from './api';
import { parseZoneRefs, sanitizeAlertGeometry } from './alert-geometry';

// urn:oid: plus dot/word segments. No slashes, query, or whitespace,
// so the result is always a single safe path segment on the pinned host.
const URN_RE = /^urn:oid:[A-Za-z0-9][A-Za-z0-9._~-]*$/;

/** Canonical fetch URL for an NWS alert id (bare urn or full
 *  api.weather.gov URL), or null if the id is not a well-formed NWS
 *  alert id. Host is pinned; callers never fetch a chosen URL. */
export function nwsAlertUrl(id: string): string | null {
  if (!id || id.length > 300) return null;
  let urn = id.trim();
  if (!URN_RE.test(urn)) {
    let parsed: URL;
    try {
      parsed = new URL(urn);
    } catch {
      return null;
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'api.weather.gov' ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return null;
    }
    let path: string;
    try {
      path = decodeURIComponent(parsed.pathname);
    } catch {
      return null;
    }
    if (!path.startsWith('/alerts/')) return null;
    urn = path.slice('/alerts/'.length);
    if (!URN_RE.test(urn)) return null;
  }
  return `https://api.weather.gov/alerts/${urn}`;
}

interface NwsFeatureLike {
  id?: string;
  geometry?: unknown;
  properties?: Record<string, string | null> & {
    parameters?: Record<string, string[]>;
    affectedZones?: string[];
  };
}

/** Map one NWS GeoJSON alert feature to a WeatherAlert with the full
 *  original description/instruction text intact. */
export function parseNwsAlertFeature(raw: unknown, fallbackId = ''): WeatherAlert | null {
  const f = raw as NwsFeatureLike | null;
  const p = f?.properties;
  if (!p?.event) return null;
  const geometry = sanitizeAlertGeometry(f?.geometry);
  return {
    id: f?.id ?? fallbackId,
    event: p.event,
    headline: p.headline ?? '',
    severity: p.severity ?? 'Unknown',
    urgency: p.urgency ?? '',
    certainty: p.certainty ?? '',
    expires: p.expires ?? null,
    ends: p.ends ?? null,
    onset: p.onset ?? p.effective ?? null,
    areaDesc: p.areaDesc ?? '',
    parameters: p.parameters ?? {},
    description: p.description ?? '',
    instruction: p.instruction ?? null,
    senderName: p.senderName ?? 'National Weather Service',
    geometry,
    zoneRefs: geometry ? [] : parseZoneRefs(p.affectedZones),
  };
}
