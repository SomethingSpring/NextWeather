// US pollen via The Weather Company Daily Pollen Forecast Index
// (api.weather.com/v3/wx/indices/pollen/forecast/daily/5day).
// Behind Worker secret WEATHERCOMPANY_API_KEY; without it the endpoint
// reports unavailable and the UI keeps Open-Meteo CAMS pollen (Europe).

export interface PollenCategory {
  risk: string; // Low | Moderate | High | Very High (as provided)
  index: number | null;
  countMean: number | null;
}

export interface PollenDay {
  date: string; // YYYY-MM-DD local
  dayOfWeek: string;
  total: PollenCategory;
  tree: PollenCategory;
  grass: PollenCategory;
  weed: PollenCategory;
}

export interface PollenForecast {
  days: PollenDay[];
  topSpecies: Array<{ name: string; risk: string; countMean: number | null }>;
}

/** CONUS bounding box (excludes AK/HI/territories, where TWC pollen
 *  coverage is not expected). Coarse by design; upstream decides. */
export function isConus(lat: number, lon: number): boolean {
  return lat >= 24.5 && lat <= 49.5 && lon >= -125 && lon <= -66.5;
}

type Raw = Record<string, unknown>;

function numAt(raw: Raw, key: string, i: number): number | null {
  const v = raw[key];
  if (Array.isArray(v) && typeof v[i] === 'number') return v[i] as number;
  return null;
}
function strAt(raw: Raw, key: string, i: number): string {
  const v = raw[key];
  if (Array.isArray(v) && typeof v[i] === 'string') return v[i] as string;
  return '';
}

function category(raw: Raw, prefix: string, i: number): PollenCategory {
  return {
    risk: strAt(raw, `${prefix}PollenRiskMean`, i) || strAt(raw, `${prefix}PollenRiskMax`, i) || 'Unknown',
    index: numAt(raw, `${prefix}PollenIndexMean`, i),
    countMean: numAt(raw, `${prefix}PollenCountMean`, i),
  };
}

/** Parse TWC daily pollen payload. Throws on malformed input so the
 *  Worker can report unavailable instead of serving garbage. */
export function parseTwcPollen(raw: unknown): PollenForecast {
  const r = raw as Raw;
  const times = r?.validTimeLocal;
  if (!r || !Array.isArray(times) || times.length === 0) {
    throw new Error('TWC pollen: no validTimeLocal');
  }
  const days: PollenDay[] = times.map((t, i) => ({
    date: String(t).slice(0, 10),
    dayOfWeek: strAt(r, 'dayOfWeek', i),
    total: category(r, 'total', i),
    tree: category(r, 'tree', i),
    grass: category(r, 'grass', i),
    weed: category(r, 'weed', i),
  }));
  // Species detail: pollenSpecies[0].{tree,grass,weed}.{species}.{name,...}
  const topSpecies: PollenForecast['topSpecies'] = [];
  const speciesRoot = Array.isArray(r.pollenSpecies) ? (r.pollenSpecies[0] as Raw | undefined) : undefined;
  if (speciesRoot) {
    for (const group of ['tree', 'grass', 'weed']) {
      const g = speciesRoot[group] as Raw | undefined;
      if (!g) continue;
      for (const [key, val] of Object.entries(g)) {
        if (key === 'name' || !val || typeof val !== 'object') continue;
        const s = val as Raw;
        const name = typeof s.name === 'string' ? s.name : key;
        if (name.toLowerCase() === group) continue; // group aggregate, not a species
        topSpecies.push({
          name,
          risk: strAt(s, 'riskMean', 0) || 'Unknown',
          countMean: numAt(s, 'countMean', 0),
        });
      }
    }
    topSpecies.sort((a, b) => (b.countMean ?? 0) - (a.countMean ?? 0));
  }
  return { days, topSpecies: topSpecies.slice(0, 3) };
}

/** One upstream call per grid cell per day: cache row is fresh only
 *  when fetched on the same UTC date it is served. */
export function pollenCacheFresh(fetchedAtMs: number, nowMs: number): boolean {
  return new Date(fetchedAtMs).toISOString().slice(0, 10) === new Date(nowMs).toISOString().slice(0, 10);
}

export type PollenUnavailableReason = 'not-configured' | 'outside-conus' | 'upstream';

export function pollenUnavailableReason(
  hasKey: boolean,
  lat: number,
  lon: number,
): PollenUnavailableReason | null {
  if (!isConus(lat, lon)) return 'outside-conus';
  if (!hasKey) return 'not-configured';
  return null;
}
