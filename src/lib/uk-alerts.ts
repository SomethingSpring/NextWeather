// UK weather warnings from the Met Office keyless RSS feeds.
// Regional feeds are coarse (whole-region warnings, not street-level);
// coords map to a region with approximate bounding boxes. Precise
// polygon warnings would need the Met Office DataHub NSWWS API key.
import type { WeatherAlert } from './api';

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
    };
  });
}
