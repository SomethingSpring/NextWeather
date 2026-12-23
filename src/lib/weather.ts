// Pure weather logic: no fetching, no DOM. Unit-tested in weather.test.ts.

export type Units = 'imperial' | 'metric';
export type IconKind =
  | 'sun'
  | 'moon'
  | 'partly'
  | 'partly-night'
  | 'cloud'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunder';

export interface CodeInfo {
  label: string;
  icon: IconKind;
}

/** WMO weather interpretation codes used by Open-Meteo. */
export function weatherCodeInfo(code: number | null | undefined, isDay = true): CodeInfo {
  switch (code) {
    case 0:
      return { label: isDay ? 'Clear sky' : 'Clear night', icon: isDay ? 'sun' : 'moon' };
    case 1:
      return { label: isDay ? 'Mainly clear' : 'Mainly clear night', icon: isDay ? 'sun' : 'moon' };
    case 2:
      return { label: 'Partly cloudy', icon: isDay ? 'partly' : 'partly-night' };
    case 3:
      return { label: 'Overcast', icon: 'cloud' };
    case 45:
    case 48:
      return { label: code === 48 ? 'Depositing rime fog' : 'Fog', icon: 'fog' };
    case 51:
    case 53:
    case 55:
      return { label: code === 51 ? 'Light drizzle' : code === 53 ? 'Drizzle' : 'Dense drizzle', icon: 'drizzle' };
    case 56:
    case 57:
      return { label: 'Freezing drizzle', icon: 'drizzle' };
    case 61:
    case 63:
    case 65:
      return { label: code === 61 ? 'Light rain' : code === 63 ? 'Rain' : 'Heavy rain', icon: 'rain' };
    case 66:
    case 67:
      return { label: 'Freezing rain', icon: 'rain' };
    case 71:
    case 73:
    case 75:
      return { label: code === 71 ? 'Light snow' : code === 73 ? 'Snow' : 'Heavy snow', icon: 'snow' };
    case 77:
      return { label: 'Snow grains', icon: 'snow' };
    case 80:
    case 81:
    case 82:
      return { label: code === 80 ? 'Light rain showers' : code === 81 ? 'Rain showers' : 'Violent rain showers', icon: 'rain' };
    case 85:
    case 86:
      return { label: code === 85 ? 'Light snow showers' : 'Snow showers', icon: 'snow' };
    case 95:
      return { label: 'Thunderstorm', icon: 'thunder' };
    case 96:
    case 99:
      return { label: 'Thunderstorm with hail', icon: 'thunder' };
    default:
      return { label: 'Unknown conditions', icon: 'cloud' };
  }
}

export function isSnowCode(code: number | null | undefined): boolean {
  return code != null && ((code >= 71 && code <= 77) || code === 85 || code === 86);
}

export function isRainCode(code: number | null | undefined): boolean {
  return code != null && ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95);
}

// --- Unit conversion. API data is requested in imperial; metric converts here. ---

export function fToC(f: number): number {
  return ((f - 32) * 5) / 9;
}

export function convertTemp(f: number | null | undefined, units: Units): number | null {
  if (f == null || Number.isNaN(f)) return null;
  return Math.round(units === 'metric' ? fToC(f) : f);
}

export function formatTemp(f: number | null | undefined, units: Units): string {
  const v = convertTemp(f, units);
  return v == null ? '--' : `${v}°`;
}

export function convertWind(mph: number | null | undefined, units: Units): number | null {
  if (mph == null || Number.isNaN(mph)) return null;
  return Math.round(units === 'metric' ? mph * 1.609344 : mph);
}

export function windUnit(units: Units): string {
  return units === 'metric' ? 'km/h' : 'mph';
}

export function formatWind(mph: number | null | undefined, units: Units): string {
  const v = convertWind(mph, units);
  return v == null ? '--' : `${v} ${windUnit(units)}`;
}

/** Inches to display string; metric shows mm. */
export function formatPrecip(inches: number | null | undefined, units: Units): string {
  if (inches == null || Number.isNaN(inches)) return '--';
  if (units === 'metric') {
    const mm = inches * 25.4;
    return `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
  }
  return `${inches.toFixed(2)} in`;
}

/** Snowfall from Open-Meteo arrives in the unit named by daily_units; normalize to inches first. */
export function snowfallToInches(value: number | null | undefined, unit: string | undefined): number | null {
  if (value == null || Number.isNaN(value)) return null;
  if (unit === 'cm') return value / 2.54;
  if (unit === 'mm') return value / 25.4;
  return value; // inch
}

/** Pressure hPa to display; imperial shows inHg. */
export function formatPressure(hpa: number | null | undefined, units: Units): string {
  if (hpa == null || Number.isNaN(hpa)) return '--';
  return units === 'metric' ? `${Math.round(hpa)} hPa` : `${(hpa * 0.029529983071445).toFixed(2)} inHg`;
}

/** Visibility meters to display; imperial shows miles. Capped: model
 *  visibility runs unrealistically high on clear days. */
export function formatVisibility(meters: number | null | undefined, units: Units): string {
  if (meters == null || Number.isNaN(meters)) return '--';
  if (units === 'metric') {
    const km = meters / 1000;
    return km >= 24 ? '24+ km' : `${km.toFixed(km < 10 ? 1 : 0)} km`;
  }
  const mi = meters / 1609.344;
  return mi >= 15 ? '15+ mi' : `${mi < 10 ? mi.toFixed(1) : Math.round(mi)} mi`;
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

export function windDirection(deg: number | null | undefined): string {
  if (deg == null || Number.isNaN(deg)) return '--';
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return COMPASS[idx];
}

export function uvLabel(uv: number | null | undefined): string {
  if (uv == null || Number.isNaN(uv)) return '--';
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}

export interface AqiInfo {
  label: string;
  color: string;
}

export function aqiInfo(aqi: number | null | undefined): AqiInfo {
  if (aqi == null || Number.isNaN(aqi)) return { label: 'Unavailable', color: '#a1a1aa' };
  if (aqi <= 50) return { label: 'Good', color: '#4ade80' };
  if (aqi <= 100) return { label: 'Moderate', color: '#facc15' };
  if (aqi <= 150) return { label: 'Unhealthy for sensitive groups', color: '#fb923c' };
  if (aqi <= 200) return { label: 'Unhealthy', color: '#ef4444' };
  if (aqi <= 300) return { label: 'Very unhealthy', color: '#c084fc' };
  return { label: 'Hazardous', color: '#f43f5e' };
}

// --- Moon phase ---

export interface MoonInfo {
  name: string;
  illumination: number; // 0-1
  ageDays: number;
  /** Fraction through the synodic cycle: 0 new, 0.5 full. */
  fraction: number;
  waxing: boolean;
  nextFullMoon: Date;
  nextNewMoon: Date;
}

const SYNODIC = 29.530588853;
// Known new moon: 2000-01-06 18:14 UTC.
const KNOWN_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14) / 86400000;

export function moonPhase(date: Date): MoonInfo {
  const days = date.getTime() / 86400000 - KNOWN_NEW_MOON;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;
  const fraction = age / SYNODIC;
  const illumination = (1 - Math.cos(2 * Math.PI * fraction)) / 2;
  let name: string;
  if (age < 1.84566) name = 'New moon';
  else if (age < 5.53699) name = 'Waxing crescent';
  else if (age < 9.22831) name = 'First quarter';
  else if (age < 12.91963) name = 'Waxing gibbous';
  else if (age < 16.61096) name = 'Full moon';
  else if (age < 20.30228) name = 'Waning gibbous';
  else if (age < 23.99361) name = 'Last quarter';
  else if (age < 27.68493) name = 'Waning crescent';
  else name = 'New moon';
  const dayMs = 86400000;
  const toFull = (SYNODIC / 2 - age + SYNODIC) % SYNODIC;
  return {
    name,
    illumination,
    ageDays: age,
    fraction,
    waxing: fraction < 0.5,
    nextFullMoon: new Date(date.getTime() + toFull * dayMs),
    nextNewMoon: new Date(date.getTime() + (SYNODIC - age) * dayMs),
  };
}

// --- Pressure trend ---

export function pressureTrend(pressures: Array<number | null>): 'Rising' | 'Falling' | 'Steady' {
  const vals = pressures.filter((p): p is number => p != null && !Number.isNaN(p));
  if (vals.length < 2) return 'Steady';
  const diff = vals[vals.length - 1] - vals[0];
  if (diff > 1) return 'Rising';
  if (diff < -1) return 'Falling';
  return 'Steady';
}

// --- Plain-English next-24h summary ---

export interface SummaryHour {
  time: string; // ISO local time from API, e.g. 2026-12-22T13:00
  tempF: number | null;
  precipProb: number | null;
  precipIn: number | null;
  snowfallIn: number | null;
  weatherCode: number | null;
  windGustMph: number | null;
  cloudCover: number | null;
}

export function hourLabel(iso: string): string {
  const h = Number(iso.slice(11, 13));
  if (Number.isNaN(h)) return iso;
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function dayPart(iso: string, refIso?: string): string {
  const h = Number(iso.slice(11, 13));
  const nextDay = refIso != null && iso.slice(0, 10) > refIso.slice(0, 10);
  if (h < 5) return 'overnight';
  if (h < 12) return nextDay ? 'tomorrow morning' : 'this morning';
  if (h < 17) return nextDay ? 'tomorrow afternoon' : 'this afternoon';
  if (h < 21) return nextDay ? 'tomorrow evening' : 'this evening';
  return nextDay ? 'tomorrow night' : 'tonight';
}

/**
 * Rule-based summary of the next 24 hours. Deterministic, no AI.
 * `hours` should start at the current hour.
 */
export function summarizeNext24(hours: SummaryHour[], units: Units = 'imperial'): string {
  const next = hours.slice(0, 24);
  if (next.length === 0) return 'Forecast summary unavailable right now.';
  const parts: string[] = [];

  // Precipitation: first hour with a meaningful chance, and totals.
  const wetIdx = next.findIndex(
    (h) => (h.precipProb ?? 0) >= 40 || (h.precipIn ?? 0) >= 0.02 || (h.snowfallIn ?? 0) >= 0.1,
  );
  const snowTotal = next.reduce((s, h) => s + (h.snowfallIn ?? 0), 0);
  const rainTotal = next.reduce((s, h) => s + (h.precipIn ?? 0), 0);
  const maxProb = Math.max(0, ...next.map((h) => h.precipProb ?? 0));
  const snowing = snowTotal >= 0.1 || next.some((h) => isSnowCode(h.weatherCode) && (h.precipProb ?? 0) >= 40);

  if (wetIdx >= 0) {
    const start = next[wetIdx];
    const kind = snowing ? 'Snow' : next.some((h) => (h.weatherCode ?? 0) >= 95) ? 'Thunderstorms' : 'Rain';
    const when = wetIdx === 0 ? 'now' : `${dayPart(start.time, next[0].time)} around ${hourLabel(start.time)}`;
    let amount = '';
    if (snowing && snowTotal >= 0.1) {
      amount = units === 'metric' ? `, about ${(snowTotal * 2.54).toFixed(0)} cm total` : `, about ${snowTotal.toFixed(1)} in total`;
    } else if (!snowing && rainTotal >= 0.05) {
      amount = `, about ${formatPrecip(rainTotal, units)} total`;
    }
    parts.push(`${kind} ${wetIdx === 0 ? 'falling' : 'starting'} ${when}${amount}.`);
  } else if (maxProb >= 20) {
    parts.push(`Mostly dry, with a small chance (${maxProb}%) of ${snowing ? 'snow showers' : 'showers'}.`);
  } else {
    parts.push('Dry for the next 24 hours.');
  }

  // Temperature trend.
  const temps = next.map((h) => h.tempF).filter((t): t is number => t != null);
  if (temps.length > 2) {
    const hi = Math.max(...temps);
    const lo = Math.min(...temps);
    const hiHour = next[temps.indexOf(hi)] ?? next[0];
    const loHour = next[temps.indexOf(lo)] ?? next[0];
    parts.push(
      `High near ${formatTemp(hi, units)} ${dayPart(hiHour.time, next[0].time)}, low near ${formatTemp(lo, units)} ${dayPart(loHour.time, next[0].time)}.`,
    );
  }

  // Wind.
  const gust = Math.max(0, ...next.map((h) => h.windGustMph ?? 0));
  if (gust >= 30) {
    const gustHour = next.find((h) => (h.windGustMph ?? 0) === gust);
    parts.push(`Windy, with gusts to ${formatWind(gust, units)}${gustHour ? ` around ${hourLabel(gustHour.time)}` : ''}.`);
  } else if (gust >= 20) {
    parts.push(`Breezy at times, gusts to ${formatWind(gust, units)}.`);
  }

  // Clearing / clouding trend.
  const earlyCloud = next.slice(0, 6).map((h) => h.cloudCover).filter((c): c is number => c != null);
  const lateCloud = next.slice(-6).map((h) => h.cloudCover).filter((c): c is number => c != null);
  if (earlyCloud.length && lateCloud.length) {
    const early = earlyCloud.reduce((a, b) => a + b, 0) / earlyCloud.length;
    const late = lateCloud.reduce((a, b) => a + b, 0) / lateCloud.length;
    if (early - late >= 40) parts.push('Skies clear out later.');
    else if (late - early >= 40) parts.push('Clouds build in later.');
  }

  return parts.join(' ');
}

export function daylightLabel(sunriseIso: string, sunsetIso: string): string {
  const rise = new Date(sunriseIso).getTime();
  const set = new Date(sunsetIso).getTime();
  if (Number.isNaN(rise) || Number.isNaN(set) || set <= rise) return '--';
  const mins = Math.round((set - rise) / 60000);
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

export function timeLabel(iso: string): string {
  // API times are local wall-clock ISO without offset; format from the string
  // so the location's timezone is respected regardless of the viewer's.
  const hh = Number(iso.slice(11, 13));
  const mm = iso.slice(14, 16);
  if (Number.isNaN(hh)) return iso;
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${suffix}`;
}

export function dateLabel(isoDate: string): { weekday: string; short: string } {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return { weekday: isoDate, short: '' };
  return {
    weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
    short: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
  };
}

/** "1999-01-12" -> "January 12, 1999". Noon parse avoids TZ day-shift. */
export function longDateLabel(isoDate: string): string {
  const d = new Date(`${isoDate.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/** SVG path for the lit part of the moon disc: outer limb semicircle
 *  on the lit side plus the elliptical terminator. Waxing lights the
 *  right limb, waning the left; terminator bulge flips at quarters. */
export function moonLitPath(cx: number, cy: number, r: number, fraction: number): string {
  const f = ((fraction % 1) + 1) % 1;
  const rx = Math.max(0.01, r * Math.abs(Math.cos(2 * Math.PI * f)));
  const top = `${cx} ${cy - r}`;
  const bottom = `${cx} ${cy + r}`;
  if (f < 0.5) {
    // Waxing: right limb lit. Crescent terminator bulges right (sweep 0
    // bottom->top), gibbous bulges left (sweep 1).
    const sweep = f < 0.25 ? 0 : 1;
    return `M ${top} A ${r} ${r} 0 0 1 ${bottom} A ${rx.toFixed(2)} ${r} 0 0 ${sweep} ${top} Z`;
  }
  // Waning: left limb lit, mirrored sweeps.
  const sweep = f < 0.75 ? 0 : 1;
  return `M ${top} A ${r} ${r} 0 0 0 ${bottom} A ${rx.toFixed(2)} ${r} 0 0 ${sweep} ${top} Z`;
}
