// Client-side data fetching. All sources are free and keyless.
import { isUkCoords } from './uk-alerts';
import { nwsAlertUrl, parseNwsAlertFeature } from './nws-alert';
import type { NationalAlertsPayload } from './national-alerts';

export type { NationalAlertsPayload };
import { AQ_CURRENT_VARS, parseAirQuality, type AirQuality } from './air-quality';
import {
  isZoneRef,
  parseZoneRefs,
  sanitizeAlertGeometry,
  type AlertGeometry,
} from './alert-geometry';

export type { AlertGeometry };

export type { AirQuality };
// Forecast data is requested in imperial units; metric display converts
// client-side (see weather.ts).

export interface Place {
  id: string;
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lon: number;
}

export interface Forecast {
  timezone: string;
  utcOffsetSeconds: number;
  current: {
    time: string;
    temperature_2m: number;
    relative_humidity_2m: number;
    apparent_temperature: number;
    is_day: number;
    precipitation: number;
    snowfall: number;
    weather_code: number;
    cloud_cover: number;
    pressure_msl: number;
    wind_speed_10m: number;
    wind_direction_10m: number;
    wind_gusts_10m: number;
  };
  hourly: {
    time: string[];
    temperature_2m: Array<number | null>;
    relative_humidity_2m: Array<number | null>;
    dew_point_2m: Array<number | null>;
    apparent_temperature: Array<number | null>;
    precipitation_probability: Array<number | null>;
    precipitation: Array<number | null>;
    snowfall: Array<number | null>;
    weather_code: Array<number | null>;
    pressure_msl: Array<number | null>;
    cloud_cover: Array<number | null>;
    visibility: Array<number | null>;
    wind_speed_10m: Array<number | null>;
    wind_direction_10m: Array<number | null>;
    wind_gusts_10m: Array<number | null>;
    uv_index: Array<number | null>;
    is_day: Array<number | null>;
  };
  hourlyUnits: Record<string, string>;
  daily: {
    time: string[];
    weather_code: Array<number | null>;
    temperature_2m_max: Array<number | null>;
    temperature_2m_min: Array<number | null>;
    apparent_temperature_max: Array<number | null>;
    apparent_temperature_min: Array<number | null>;
    sunrise: string[];
    sunset: string[];
    moonrise?: Array<string | null>;
    moonset?: Array<string | null>;
    uv_index_max: Array<number | null>;
    precipitation_sum: Array<number | null>;
    snowfall_sum: Array<number | null>;
    precipitation_probability_max: Array<number | null>;
    wind_speed_10m_max: Array<number | null>;
    wind_gusts_10m_max: Array<number | null>;
    wind_direction_10m_dominant: Array<number | null>;
  };
  dailyUnits: Record<string, string>;
}

export interface WeatherAlert {
  id: string;
  event: string;
  headline: string;
  severity: string;
  urgency: string;
  certainty?: string;
  /** Message expiry; `ends` is when the event itself ends. */
  expires: string | null;
  ends?: string | null;
  onset?: string | null;
  areaDesc?: string;
  parameters?: Record<string, string[]>;
  description: string;
  instruction: string | null;
  senderName: string;
  /** Map shape for the radar overlay; null for zone/area alerts whose
   *  upstream product carries no polygon (never invented). */
  geometry?: AlertGeometry | null;
  /** NWS affected-zone refs ("forecast/PAZ106") for area alerts; the
   *  radar lazily resolves them to real zone boundaries via /api/zones. */
  zoneRefs?: string[];
  /** Merged zone boundaries, filled in by the radar overlay only. */
  zoneGeometry?: AlertGeometry | null;
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    const host = url.startsWith('/') ? 'NextWeather API' : new URL(url).hostname;
    throw new Error(`Request failed (${res.status}) for ${host}`);
  }
  return (await res.json()) as T;
}

/** Coordinates sent to our own Worker API are rounded to the ~1.1 km
 *  grid first; exact positions never leave the browser for /api/*. */
export function roundedCoords(place: Place): { lat: string; lon: string } {
  const round2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
  return { lat: round2(place.lat), lon: round2(place.lon) };
}

export async function fetchForecast(place: Place, signal?: AbortSignal): Promise<Forecast> {
  const params = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    timezone: 'auto',
    forecast_days: '10',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,snowfall,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly:
      'temperature_2m,relative_humidity_2m,dew_point_2m,apparent_temperature,precipitation_probability,precipitation,snowfall,weather_code,pressure_msl,cloud_cover,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,is_day',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,sunrise,sunset,moonrise,moonset,uv_index_max,precipitation_sum,snowfall_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant',
  });
  const raw = await getJson<Record<string, unknown>>(
    `https://api.open-meteo.com/v1/forecast?${params}`,
    signal,
  );
  return {
    timezone: String(raw.timezone ?? 'UTC'),
    utcOffsetSeconds: Number(raw.utc_offset_seconds ?? 0),
    current: raw.current as Forecast['current'],
    hourly: raw.hourly as Forecast['hourly'],
    hourlyUnits: (raw.hourly_units as Record<string, string>) ?? {},
    daily: raw.daily as Forecast['daily'],
    dailyUnits: (raw.daily_units as Record<string, string>) ?? {},
  };
}

/** Current temps for favorite chips, one multi-location request. */
export async function fetchFavoriteTemps(places: Place[], signal?: AbortSignal): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (places.length === 0) return out;
  const params = new URLSearchParams({
    latitude: places.map((p) => p.lat).join(','),
    longitude: places.map((p) => p.lon).join(','),
    current: 'temperature_2m',
    temperature_unit: 'fahrenheit',
    timezone: 'auto',
  });
  const raw = await getJson<unknown>(`https://api.open-meteo.com/v1/forecast?${params}`, signal);
  const list = Array.isArray(raw) ? raw : [raw];
  list.forEach((entry, i) => {
    const temp = (entry as { current?: { temperature_2m?: number } })?.current?.temperature_2m;
    if (typeof temp === 'number' && places[i]) out.set(places[i].id, temp);
  });
  return out;
}

export async function fetchAirQuality(place: Place, signal?: AbortSignal): Promise<AirQuality> {
  const params = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    timezone: 'auto',
    current: AQ_CURRENT_VARS,
    hourly: 'us_aqi',
    forecast_days: '3',
  });
  const raw = await getJson<unknown>(
    `https://air-quality-api.open-meteo.com/v1/air-quality?${params}`,
    signal,
  );
  return parseAirQuality(raw);
}

export type AlertsSource = 'nws' | 'metoffice' | 'none';

export async function fetchAlerts(
  place: Place,
  signal?: AbortSignal,
): Promise<{ alerts: WeatherAlert[]; source: AlertsSource }> {
  if (isUkCoords(place.lat, place.lon)) {
    const raw = await getJson<{ alerts?: WeatherAlert[] }>(
      `/api/alerts-uk?lat=${roundedCoords(place).lat}&lon=${roundedCoords(place).lon}`,
      signal,
    );
    return { alerts: raw.alerts ?? [], source: 'metoffice' };
  }
  const inUs = place.lat >= 18 && place.lat <= 72 && place.lon >= -172 && place.lon <= -66;
  if (!inUs) return { alerts: [], source: 'none' };
  const url = `https://api.weather.gov/alerts/active?point=${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
  const raw = await getJson<{
    features?: Array<{
      id: string;
      geometry?: unknown;
      properties: Record<string, string | null> & {
        parameters?: Record<string, string[]>;
        affectedZones?: string[];
      };
    }>;
  }>(url, signal);
  return { source: 'nws' as const, alerts: (raw.features ?? []).map((f) => ({
    id: f.id,
    event: f.properties.event ?? 'Weather alert',
    headline: f.properties.headline ?? '',
    severity: f.properties.severity ?? 'Unknown',
    urgency: f.properties.urgency ?? '',
    certainty: f.properties.certainty ?? '',
    expires: f.properties.expires ?? null,
    ends: f.properties.ends ?? null,
    onset: f.properties.onset ?? f.properties.effective ?? null,
    areaDesc: f.properties.areaDesc ?? '',
    parameters: f.properties.parameters ?? {},
    description: f.properties.description ?? '',
    instruction: f.properties.instruction ?? null,
    senderName: f.properties.senderName ?? 'National Weather Service',
    geometry: sanitizeAlertGeometry(f.geometry),
    zoneRefs: f.geometry ? [] : parseZoneRefs(f.properties.affectedZones),
  })) };
}

/** Zone boundary geometries via the Worker proxy (edge-cached there;
 *  zones are static). Session-cached and deduped here so Overview
 *  mini-radar and Radar view share one request per zone. */
const zoneGeometryCache = new Map<string, Promise<AlertGeometry | null>>();
export function fetchZoneGeometries(refs: string[]): Promise<Map<string, AlertGeometry | null>> {
  const wanted = [...new Set(refs.filter(isZoneRef))];
  const missing = wanted.filter((ref) => !zoneGeometryCache.has(ref));
  if (missing.length > 0) {
    // Chunk under the Worker's per-request cap.
    for (let i = 0; i < missing.length; i += 60) {
      const chunk = missing.slice(i, i + 60);
      const request = getJson<{ zones?: Record<string, unknown> }>(
        `/api/zones?ids=${chunk.map(encodeURIComponent).join(',')}`,
      ).then((raw) => raw.zones ?? {});
      for (const ref of chunk) {
        zoneGeometryCache.set(
          ref,
          request.then(
            (zones) => sanitizeAlertGeometry(zones[ref]),
            () => {
              zoneGeometryCache.delete(ref); // failure is retryable
              return null;
            },
          ),
        );
      }
    }
  }
  return Promise.all(
    wanted.map(async (ref) => [ref, await zoneGeometryCache.get(ref)!] as const),
  ).then((entries) => new Map(entries));
}

/** Every active alert nationwide for the National radar view, via the
 *  Worker (edge-cached there ~5 min, zone shapes deduped/simplified).
 *  Geometries are re-sanitized on receipt like all upstream shapes. */
export async function fetchNationalAlerts(
  region: 'us' | 'uk',
  signal?: AbortSignal,
): Promise<NationalAlertsPayload> {
  const raw = await getJson<NationalAlertsPayload>(
    `/api/alerts-national?region=${region}`,
    signal,
  );
  const zones: NationalAlertsPayload['zones'] = {};
  for (const [ref, geometry] of Object.entries(raw.zones ?? {})) {
    const clean = sanitizeAlertGeometry(geometry);
    if (clean && isZoneRef(ref)) zones[ref] = clean;
  }
  return {
    region,
    generatedAt: raw.generatedAt,
    count: raw.alerts?.length ?? 0,
    zones,
    alerts: (raw.alerts ?? []).map((a) => ({
      ...a,
      geometry: sanitizeAlertGeometry(a.geometry),
      zoneRefs: (a.zoneRefs ?? []).filter(isZoneRef),
    })),
  };
}

/** Full original text of one NWS alert by id, for National-view
 *  shape clicks (the national payload is slim). Primary route is the
 *  Worker /api/alert proxy (proper User-Agent, edge-cached); direct
 *  api.weather.gov is the fallback. One retry with backoff across
 *  routes, session-cached and deduped so picker prefetch and the
 *  click share one request. Null only after every route fails. */
const fullAlertCache = new Map<string, Promise<WeatherAlert | null>>();
export function fetchNwsAlertById(id: string): Promise<WeatherAlert | null> {
  const direct = nwsAlertUrl(id);
  if (!direct) return Promise.resolve(null);
  let pending = fullAlertCache.get(direct);
  if (!pending) {
    pending = (async () => {
      const routes = [
        () =>
          getJson<{ alert?: WeatherAlert }>(
            `/api/alert?id=${encodeURIComponent(id)}`,
          ).then((raw) => raw.alert ?? null),
        () => getJson<unknown>(direct).then((raw) => parseNwsAlertFeature(raw, id)),
      ];
      for (let attempt = 0; attempt < 2; attempt++) {
        for (const route of routes) {
          try {
            const alert = await route();
            if (alert?.event) return alert;
          } catch {
            // try next route / retry
          }
        }
        if (attempt === 0) await new Promise((r) => setTimeout(r, 600));
      }
      return null;
    })();
    fullAlertCache.set(direct, pending);
    // Failures stay retryable on the next click.
    pending.then((alert) => {
      if (!alert) fullAlertCache.delete(direct);
    });
  }
  return pending;
}

/** Warm the full-text cache (picker open / hover) so the detail
 *  sheet opens with original text already in hand. */
export function prefetchNwsAlert(id: string): void {
  void fetchNwsAlertById(id).catch(() => undefined);
}

/** Granite summary for one alert. Worker fetches the alert server-side
 *  by id and D1-caches; null means fall back to parsed sections.
 *  In-flight/resolved requests are deduped per alert for the session so
 *  banner, Alerts view, and detail sheet share one request. */
const alertSummaryCache = new Map<string, Promise<string | null>>();
export function fetchAlertSummary(
  alertId: string,
  source: AlertsSource,
  place: Place,
  _signal?: AbortSignal,
): Promise<string | null> {
  const key = `${source}:${alertId}`;
  let cached = alertSummaryCache.get(key);
  if (!cached) {
    const rounded = roundedCoords(place);
    const params = new URLSearchParams({
      id: alertId,
      source: source === 'metoffice' ? 'metoffice' : 'nws',
      lat: rounded.lat,
      lon: rounded.lon,
    });
    cached = getJson<{ summary?: string | null }>(`/api/alert-summary?${params}`)
      .then((raw) => {
        const summary = raw.summary ?? null;
        if (!summary) alertSummaryCache.delete(key); // failure is retryable
        return summary;
      })
      .catch((err) => {
        alertSummaryCache.delete(key);
        throw err;
      });
    alertSummaryCache.set(key, cached);
  }
  return cached;
}

interface GeocodeResult {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  // US ZIP codes: Open-Meteo geocoding is name-based, so use Zippopotam.
  if (/^\d{5}$/.test(q)) {
    try {
      const raw = await getJson<{
        places?: Array<{ 'place name': string; state: string; latitude: string; longitude: string }>;
      }>(`https://api.zippopotam.us/us/${q}`, signal);
      const p = raw.places?.[0];
      if (p) {
        return [
          {
            id: `zip-${q}`,
            name: p['place name'],
            admin1: p.state,
            country: 'United States',
            lat: Number(p.latitude),
            lon: Number(p.longitude),
          },
        ];
      }
    } catch {
      // fall through to name search
    }
  }
  const params = new URLSearchParams({ name: q, count: '8', language: 'en', format: 'json' });
  const raw = await getJson<{ results?: GeocodeResult[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?${params}`,
    signal,
  );
  return (raw.results ?? []).map((r) => ({
    id: `geo-${r.id}`,
    name: r.name,
    admin1: r.admin1,
    country: r.country,
    lat: r.latitude,
    lon: r.longitude,
  }));
}

export async function reverseGeocode(lat: number, lon: number): Promise<Place> {
  const fallback: Place = { id: `loc-${lat.toFixed(3)},${lon.toFixed(3)}`, name: 'Current location', lat, lon };
  try {
    const raw = await getJson<{ city?: string; locality?: string; principalSubdivision?: string; countryName?: string }>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`,
    );
    const name = raw.city || raw.locality;
    if (!name) return fallback;
    return {
      id: fallback.id,
      name,
      admin1: raw.principalSubdivision,
      country: raw.countryName,
      lat,
      lon,
    };
  } catch {
    return fallback;
  }
}

export interface RadarFrame {
  time: number;
  path: string;
  kind: 'past' | 'nowcast';
}

export interface RadarFrames {
  host: string;
  frames: RadarFrame[];
  /** Index of the most recent observed (past) frame; default view. */
  latestPastIdx: number;
  source: 'librewxr' | 'rainviewer';
  tileSize: 256 | 512;
  /** Native tile zoom cap (MapLibre source maxzoom). */
  maxZoom: number;
  colorScheme: number;
}

interface RadarMetadata {
  host: string;
  radar?: {
    past?: Array<{ time: number; path: string }>;
    nowcast?: Array<{ time: number; path: string }>;
  };
}

// HD radar: LibreWXR's public instance serves RainViewer-v2-compatible
// metadata with 512px tiles to zoom 12 plus 1h nowcast (CC-BY-4.0).
// RainViewer free tier caps zoom at 7, so it is the automatic fallback
// if LibreWXR metadata or tiles fail.
export async function fetchRadarFrames(
  signal?: AbortSignal,
  forceRainViewer = false,
): Promise<RadarFrames> {
  if (!forceRainViewer) {
    try {
      const raw = await getJson<RadarMetadata>(
        'https://api.librewxr.net/public/weather-maps.json',
        signal,
      );
      const past = (raw.radar?.past ?? []).map((f) => ({ ...f, kind: 'past' as const }));
      const nowcast = (raw.radar?.nowcast ?? []).map((f) => ({
        ...f,
        kind: 'nowcast' as const,
      }));
      if (past.length === 0) throw new Error('No LibreWXR frames');
      return {
        host: raw.host,
        frames: [...past, ...nowcast],
        latestPastIdx: past.length - 1,
        source: 'librewxr',
        tileSize: 512,
        maxZoom: 12,
        colorScheme: 2, // Universal Blue
      };
    } catch (e) {
      if (signal?.aborted) throw e;
      // fall through to RainViewer
    }
  }
  const raw = await getJson<RadarMetadata>(
    'https://api.rainviewer.com/public/weather-maps.json',
    signal,
  );
  const past = (raw.radar?.past ?? []).map((f) => ({ ...f, kind: 'past' as const }));
  return {
    host: raw.host,
    frames: past,
    latestPastIdx: Math.max(0, past.length - 1),
    source: 'rainviewer',
    tileSize: 256,
    maxZoom: 7,
    colorScheme: 2,
  };
}
