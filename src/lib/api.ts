// Client-side data fetching. All sources are free and keyless.
import { isUkCoords } from './uk-alerts';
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

export interface AirQuality {
  usAqi: number | null;
  pm25: number | null;
  ozone: number | null;
  pollen: number | null; // max of available pollen types, grains/m3
  time: string | null;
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
}

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Request failed (${res.status}) for ${new URL(url).hostname}`);
  return (await res.json()) as T;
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
    current: 'us_aqi,pm2_5,ozone,grass_pollen,birch_pollen,ragweed_pollen,alder_pollen,mugwort_pollen,olive_pollen',
  });
  const raw = await getJson<{ current?: Record<string, number | string | null> }>(
    `https://air-quality-api.open-meteo.com/v1/air-quality?${params}`,
    signal,
  );
  const c = raw.current ?? {};
  const pollenVals = ['grass_pollen', 'birch_pollen', 'ragweed_pollen', 'alder_pollen', 'mugwort_pollen', 'olive_pollen']
    .map((k) => c[k])
    .filter((v): v is number => typeof v === 'number');
  return {
    usAqi: typeof c.us_aqi === 'number' ? c.us_aqi : null,
    pm25: typeof c.pm2_5 === 'number' ? c.pm2_5 : null,
    ozone: typeof c.ozone === 'number' ? c.ozone : null,
    pollen: pollenVals.length ? Math.max(...pollenVals) : null,
    time: typeof c.time === 'string' ? c.time : null,
  };
}

export type AlertsSource = 'nws' | 'metoffice' | 'none';

export async function fetchAlerts(
  place: Place,
  signal?: AbortSignal,
): Promise<{ alerts: WeatherAlert[]; source: AlertsSource }> {
  if (isUkCoords(place.lat, place.lon)) {
    const raw = await getJson<{ alerts?: WeatherAlert[] }>(
      `/api/alerts-uk?lat=${place.lat}&lon=${place.lon}`,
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
      properties: Record<string, string | null> & { parameters?: Record<string, string[]> };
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
  })) };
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

export interface RadarFrames {
  host: string;
  frames: Array<{ time: number; path: string }>;
}

export async function fetchRadarFrames(signal?: AbortSignal): Promise<RadarFrames> {
  const raw = await getJson<{
    host: string;
    radar?: { past?: Array<{ time: number; path: string }>; nowcast?: Array<{ time: number; path: string }> };
  }>('https://api.rainviewer.com/public/weather-maps.json', signal);
  return { host: raw.host, frames: raw.radar?.past ?? [] };
}
