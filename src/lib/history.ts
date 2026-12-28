// Canonical location identity + history aggregation, shared by the
// Worker API and unit tests.
//
// Identity rule: a location IS its 2-decimal-place coordinate grid cell
// (~1.1 km). Names never key anything: Springfield, CO and Springfield,
// IL are different cells; "Lakewood" vs "Lakewood, CO" at the same
// coordinates are the same cell. History and AI-summary rows key by the
// locations.id resolved from grid_key, so they cannot cross locations.

export interface CanonicalLocation {
  gridKey: string;
  gridLat: number;
  gridLon: number;
  cellMinLat: number;
  cellMaxLat: number;
  cellMinLon: number;
  cellMaxLon: number;
}

function round2(v: number): number {
  // Avoid -0.00 keys.
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function canonicalLocation(lat: number, lon: number): CanonicalLocation {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('Invalid coordinates');
  }
  const gridLat = round2(lat);
  const gridLon = round2(lon);
  return {
    gridKey: `${gridLat.toFixed(2)},${gridLon.toFixed(2)}`,
    gridLat,
    gridLon,
    cellMinLat: gridLat - 0.005,
    cellMaxLat: gridLat + 0.005,
    cellMinLon: gridLon - 0.005,
    cellMaxLon: gridLon + 0.005,
  };
}

/** Cap and sanitize a caller-supplied display name. Names are display
 *  metadata only; they must never carry markup, control characters, or
 *  prompt-length payloads into D1 or the AI prompt. */
export function sanitizeName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  return cleaned || null;
}

export const MAX_ALIASES = 8;

/** Merge a newly seen name into display name + aliases. The first
 *  established display name wins: a later caller must not be able to
 *  rename (deface) a location for everyone by sending a longer name.
 *  Aliases are sanitized and capped. */
export function mergeNames(
  displayName: string | null,
  aliases: string[],
  incoming: string | null | undefined,
): { displayName: string | null; aliases: string[] } {
  const cleanDisplay = sanitizeName(displayName);
  const name = sanitizeName(incoming);
  const all: string[] = [];
  for (const candidate of [cleanDisplay, ...aliases.map(sanitizeName), name]) {
    if (candidate && !all.includes(candidate)) all.push(candidate);
  }
  return {
    displayName: cleanDisplay ?? name,
    aliases: all.slice(0, MAX_ALIASES).sort(),
  };
}

export interface HistoryDay {
  date: string;
  tmaxF: number | null;
  tminF: number | null;
  tmeanF: number | null;
  precipIn: number | null;
  snowfallIn: number | null;
  windMaxMph: number | null;
  weatherCode: number | null;
  provisional?: boolean;
}

export interface HistoryStats {
  days: number;
  recordHigh: { date: string; value: number } | null;
  recordLow: { date: string; value: number } | null;
  avgHighF: number | null;
  avgLowF: number | null;
  totalPrecipIn: number;
  totalSnowIn: number;
  wetDays: number;
}

export function historyStats(days: HistoryDay[]): HistoryStats {
  const highs = days.filter((d) => d.tmaxF != null);
  const lows = days.filter((d) => d.tminF != null);
  const avg = (vals: number[]) =>
    vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10 : null;
  return {
    days: days.length,
    recordHigh: highs.length
      ? highs.reduce((best, d) => (d.tmaxF! > best.value ? { date: d.date, value: d.tmaxF! } : best), {
          date: highs[0].date,
          value: highs[0].tmaxF!,
        })
      : null,
    recordLow: lows.length
      ? lows.reduce((best, d) => (d.tminF! < best.value ? { date: d.date, value: d.tminF! } : best), {
          date: lows[0].date,
          value: lows[0].tminF!,
        })
      : null,
    avgHighF: avg(highs.map((d) => d.tmaxF!)),
    avgLowF: avg(lows.map((d) => d.tminF!)),
    totalPrecipIn: Math.round(days.reduce((a, d) => a + (d.precipIn ?? 0), 0) * 100) / 100,
    totalSnowIn: Math.round(days.reduce((a, d) => a + (d.snowfallIn ?? 0), 0) * 100) / 100,
    wetDays: days.filter((d) => (d.precipIn ?? 0) >= 0.01).length,
  };
}

/** Contiguous missing date ranges within [start, end] given existing
 *  dates, so backfill fetches gaps only. Dates are YYYY-MM-DD. */
export function missingRanges(
  existing: Set<string>,
  start: string,
  end: string,
): Array<{ start: string; end: string }> {
  const ranges: Array<{ start: string; end: string }> = [];
  const dayMs = 86400000;
  const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const toStr = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  let runStart: number | null = null;
  for (let ms = toMs(start); ms <= toMs(end); ms += dayMs) {
    const missing = !existing.has(toStr(ms));
    if (missing && runStart === null) runStart = ms;
    if (!missing && runStart !== null) {
      ranges.push({ start: toStr(runStart), end: toStr(ms - dayMs) });
      runStart = null;
    }
  }
  if (runStart !== null) ranges.push({ start: toStr(runStart), end });
  return ranges;
}

/** AI summary cache key: location is in the table's unique constraint;
 *  the key itself is the forecast hour bucket + a hash of the computed
 *  facts, so identical facts in the same hour cost zero neurons and a
 *  changed forecast regenerates. */
export function summaryCacheKey(factsJson: string, epochMs: number): string {
  const hourBucket = new Date(epochMs).toISOString().slice(0, 13);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < factsJson.length; i++) {
    const c = factsJson.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0;
  }
  return `${hourBucket}:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}
