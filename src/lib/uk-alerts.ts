// UK weather warnings from the Met Office. Primary: DataHub NSWWS
// polygon feed (Worker secret METOFFICE_API_KEY, point-in-polygon).
// Fallback: keyless regional RSS feeds, coarse whole-region warnings;
// coords map to a region with approximate bounding boxes.
import type { WeatherAlert } from './api';
import { sanitizeAlertGeometry } from './alert-geometry';

export interface MetOfficeRegion {
  code: string;
  name: string;
}

const REGIONS: Array<MetOfficeRegion & { test: (lat: number, lon: number) => boolean }> = [
  { code: 'ni', name: 'Northern Ireland', test: (la, lo) => la >= 54.0 && la <= 55.35 && lo >= -8.3 && lo <= -5.35 },
  { code: 'os', name: 'Orkney & Shetland', test: (la) => la >= 58.6 },
  { code: 'he', name: 'Highlands & Eilean Siar', test: (la, lo) => la >= 56.7 && lo < -3.4 },
  { code: 'gr', name: 'Grampian', test: (la, lo) => la >= 56.6 && lo >= -3.4 },
  { code: 'st', name: 'Strathclyde', test: (la, lo) => la >= 54.9 && lo < -3.9 },
  { code: 'ta', name: 'Central, Tayside & Fife', test: (la, lo) => la >= 56.05 && lo >= -3.9 && lo < -2.2 },
  { code: 'dg', name: 'Dumfries, Galloway, Lothian & Borders', test: (la) => la >= 54.6 },
  { code: 'ne', name: 'North East England', test: (la, lo) => la >= 54.55 && lo >= -2.3 },
  { code: 'nw', name: 'North West England', test: (la, lo) => la >= 53.15 && lo < -2.0 },
  { code: 'yh', name: 'Yorkshire & Humber', test: (la) => la >= 53.3 },
  { code: 'wl', name: 'Wales', test: (la, lo) => la >= 51.3 && lo < -2.6 },
  { code: 'sw', name: 'South West England', test: (la, lo) => la < 51.65 && lo < -2.1 },
  { code: 'wm', name: 'West Midlands', test: (la, lo) => la >= 51.85 && lo < -1.35 },
  { code: 'em', name: 'East Midlands', test: (la, lo) => la >= 52.55 && lo < -0.25 },
  { code: 'ee', name: 'East of England', test: (la, lo) => la >= 51.75 && lo >= -0.65 },
  { code: 'se', name: 'London & South East England', test: () => true },
];

/** UK bounding area, excluding the Republic of Ireland as best-effort. */
export function isUkCoords(lat: number, lon: number): boolean {
  if (lat < 49.8 || lat > 60.9 || lon < -8.7 || lon > 1.9) return false;
  // Republic of Ireland: south/west of Northern Ireland's box.
  const inNi = lat >= 54.0 && lat <= 55.35 && lon >= -8.3 && lon <= -5.35;
  if (!inNi && lon < -5.4 && lat < 55.4) return false;
  return true;
}

export function regionForCoords(lat: number, lon: number): MetOfficeRegion | null {
  if (!isUkCoords(lat, lon)) return null;
  const r = REGIONS.find((x) => x.test(lat, lon));
  return r ? { code: r.code, name: r.name } : { code: 'UK', name: 'UK' };
}

export function severityForLevel(level: string): string {
  switch (level.toLowerCase()) {
    case 'red':
      return 'Extreme';
    case 'amber':
      return 'Severe';
    case 'yellow':
      return 'Moderate';
    default:
      return 'Unknown';
  }
}

function decodeXml(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(item: string, name: string): string {
  const m = item.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decodeXml(m[1]) : '';
}

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** "1200 Fri 02 Jan" / "2359 Fri 02 Jan 2027" -> ISO (treated as UTC;
 *  UK local is UTC or UTC+1, close enough for an "until" label). */
export function parseMetOfficeValid(text: string, which: 'from' | 'to', now = new Date()): string | null {
  // "Valid from 1200 Fri 02 Jan to 2359 Fri 02 Jan"
  const re = new RegExp(
    which === 'from'
      ? 'valid from\\s+(\\d{3,4})\\s+\\w{3}\\s+(\\d{1,2})\\s+(\\w{3})(?:\\s+(\\d{4}))?'
      : '\\bto\\s+(\\d{3,4})\\s+\\w{3}\\s+(\\d{1,2})\\s+(\\w{3})(?:\\s+(\\d{4}))?',
    'i',
  );
  const m = text.match(re);
  if (!m) return null;
  const hhmm = m[1].padStart(4, '0');
  const month = MONTHS[m[3].toLowerCase()];
  if (month == null) return null;
  let year = m[4] ? Number(m[4]) : now.getUTCFullYear();
  let d = new Date(Date.UTC(year, month, Number(m[2]), Number(hhmm.slice(0, 2)), Number(hhmm.slice(2))));
  // No year given and date far in the past: it belongs to next year.
  if (!m[4] && d.getTime() < now.getTime() - 30 * 86400000) {
    year += 1;
    d = new Date(Date.UTC(year, month, Number(m[2]), Number(hhmm.slice(0, 2)), Number(hhmm.slice(2))));
  }
  return d.toISOString();
}

export function parseMetOfficeRss(xml: string, region: MetOfficeRegion): WeatherAlert[] {
  const items = [...xml.matchAll(/<item[^>]*>([\s\S]*?)<\/item>/gi)];
  return items.map(([, item], i) => {
    const title = tag(item, 'title');
    const description = tag(item, 'description');
    const link = tag(item, 'link');
        // Title shape: "Yellow warning of rain affecting London & South East England"
    const levelMatch = title.match(/\b(yellow|amber|red)\b/i);
    const level = levelMatch?.[1] ?? '';
    const typeMatch = title.match(/warning of ([a-z ]+?)(?: affecting| valid|$)/i);
    const event = level
      ? `${level[0].toUpperCase()}${level.slice(1).toLowerCase()} warning${typeMatch ? ` of ${typeMatch[1].trim()}` : ''}`
      : title || 'Met Office warning';
    const onset = parseMetOfficeValid(description, 'from');
    const ends = parseMetOfficeValid(description, 'to');
    return {
      id: link || `metoffice-${region.code}-${i}`,
      event,
      headline: title,
      severity: severityForLevel(level),
      urgency: '',
      certainty: '',
      expires: ends,
      ends,
      onset,
      areaDesc: `${region.name} (region)`,
      parameters: {},
      description,
      instruction: null,
      senderName: 'Met Office',
      geometry: null, // regional RSS carries no polygon
    };
  });
}

// ---- NSWWS polygon feed (DataHub) ----
// GeoJSON properties per Met Office NSWWS docs (warningLevel,
// weatherType[], warningHeadline, warningFurtherDetails, whatToExpect[],
// validFromDate/validToDate, affectedAreas[{regionName, subRegions}]).
// Mapping is defensive: several candidate names per field, so a v1.1
// rename degrades to a plainer alert instead of breaking.

type Ring = Array<[number, number]>; // [lon, lat] pairs

/** Ray casting; ring may or may not repeat its first point. */
export function pointInRing(lat: number, lon: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Polygon coordinates: [outer ring, ...holes]. */
export function pointInPolygon(lat: number, lon: number, polygon: Ring[]): boolean {
  if (!polygon.length || !pointInRing(lat, lon, polygon[0])) return false;
  return !polygon.slice(1).some((hole) => pointInRing(lat, lon, hole));
}

export function geometryContainsPoint(
  geometry: { type?: string; coordinates?: unknown } | null | undefined,
  lat: number,
  lon: number,
): boolean {
  if (!geometry?.coordinates) return false;
  if (geometry.type === 'Polygon') {
    return pointInPolygon(lat, lon, geometry.coordinates as Ring[]);
  }
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as Ring[][]).some((p) => pointInPolygon(lat, lon, p));
  }
  return false;
}

/** Atom feed -> rel="related" snapshot URL (the issued-warnings GeoJSON). */
export function parseNswwsRelatedLink(atomXml: string): string | null {
  for (const m of atomXml.matchAll(/<link\b[^>]*>/gi)) {
    const tagText = m[0];
    if (!/rel\s*=\s*["']related["']/i.test(tagText)) continue;
    const href = tagText.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    if (href) return href.replace(/&amp;/g, '&');
  }
  return null;
}

function pickString(props: Record<string, unknown>, names: string[]): string {
  for (const n of names) {
    const v = props[n];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function pickStringList(props: Record<string, unknown>, names: string[]): string[] {
  for (const n of names) {
    const v = props[n];
    if (Array.isArray(v)) {
      const out = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
      if (out.length) return out;
    } else if (typeof v === 'string' && v.trim()) {
      return [v.trim()];
    }
  }
  return [];
}

function areaText(props: Record<string, unknown>): string {
  const areas = props.affectedAreas ?? props.areas ?? props.regions;
  if (Array.isArray(areas)) {
    const parts = areas.flatMap((a) => {
      if (typeof a === 'string') return [a];
      if (a && typeof a === 'object') {
        const o = a as Record<string, unknown>;
        const subs = Array.isArray(o.subRegions)
          ? o.subRegions.filter((s): s is string => typeof s === 'string')
          : [];
        if (subs.length) return subs;
        const name = pickString(o, ['regionName', 'name', 'areaName']);
        return name ? [name] : [];
      }
      return [];
    });
    if (parts.length) return `${parts.join(', ')} (warning area)`;
  }
  const flat = pickString(props, ['areaDesc', 'areaDescription', 'area']);
  return flat ? `${flat} (warning area)` : 'Warning area covering this location';
}

export interface NswwsFeature {
  properties?: Record<string, unknown>;
  geometry?: { type?: string; coordinates?: unknown } | null;
}

/** Map one NSWWS feature to the shared alert shape, or null if the
 *  warning is cancelled/expired. Caller filters by point-in-polygon. */
export function mapNswwsFeature(feature: NswwsFeature, index = 0): WeatherAlert | null {
  const props = feature.properties ?? {};
  const status = pickString(props, ['warningStatus', 'status']).toUpperCase();
  if (status === 'CANCELLED' || status === 'CANCELED' || status === 'EXPIRED') return null;
  const levelRaw = pickString(props, ['warningLevel', 'level', 'colour', 'color', 'severity']);
  const level = (levelRaw.match(/yellow|amber|red/i)?.[0] ?? '').toLowerCase();
  const types = pickStringList(props, ['weatherType', 'weatherTypes', 'type', 'event'])
    .map((t) => t.toLowerCase().replace(/_/g, ' ').trim())
    .filter(Boolean);
  const headline = pickString(props, ['warningHeadline', 'headline', 'title']);
  const event = level
    ? `${level[0].toUpperCase()}${level.slice(1)} warning${types.length ? ` of ${types.join(' and ')}` : ''}`
    : headline || 'Met Office warning';
  const onset = pickString(props, ['validFromDate', 'validFrom', 'validityStart', 'onset', 'effective']) || null;
  const ends = pickString(props, ['validToDate', 'validTo', 'validityEnd', 'ends', 'expires']) || null;
  const details = pickString(props, ['warningFurtherDetails', 'furtherDetails', 'description', 'details']);
  const expect = pickStringList(props, ['whatToExpect', 'impacts', 'expectedImpacts']);
  return {
    id: pickString(props, ['warningId', 'id']) || `nswws-${index}`,
    event,
    headline: headline || event,
    severity: severityForLevel(level),
    urgency: '',
    certainty: '',
    expires: ends,
    ends,
    onset,
    areaDesc: areaText(props),
    parameters: {},
    description: details || headline,
    instruction: expect.length ? `What to expect:\n${expect.map((e) => `• ${e}`).join('\n')}` : null,
    senderName: 'Met Office (NSWWS)',
    // Warning polygon for the radar overlay, sanitized + point-capped
    // so a huge NSWWS outline cannot bloat the response or the cache.
    geometry: sanitizeAlertGeometry(feature.geometry),
  };
}

/** All NSWWS warnings whose polygon covers the point. Throws on a
 *  malformed collection so the Worker can fall back to RSS. */
export function alertsFromNswwsGeoJson(raw: unknown, lat: number, lon: number): WeatherAlert[] {
  const fc = raw as { type?: string; features?: unknown };
  if (!fc || !Array.isArray(fc.features)) throw new Error('NSWWS: not a FeatureCollection');
  const alerts: WeatherAlert[] = [];
  fc.features.forEach((f, i) => {
    const feature = f as NswwsFeature;
    if (!geometryContainsPoint(feature.geometry, lat, lon)) return;
    const alert = mapNswwsFeature(feature, i);
    if (alert) alerts.push(alert);
  });
  return alerts;
}

/** Every current NSWWS warning, for the UK national radar view.
 *  Throws on a malformed collection so the Worker can fall back. */
export function allAlertsFromNswwsGeoJson(raw: unknown): WeatherAlert[] {
  const fc = raw as { type?: string; features?: unknown };
  if (!fc || !Array.isArray(fc.features)) throw new Error('NSWWS: not a FeatureCollection');
  const alerts: WeatherAlert[] = [];
  fc.features.forEach((f, i) => {
    const alert = mapNswwsFeature(f as NswwsFeature, i);
    if (alert) alerts.push(alert);
  });
  return alerts;
}

/** Source selection: NSWWS only when a key exists and it answered. */
export function ukFeedSource(hasKey: boolean, nswwsOk: boolean): 'nswws' | 'rss' {
  return hasKey && nswwsOk ? 'nswws' : 'rss';
}
