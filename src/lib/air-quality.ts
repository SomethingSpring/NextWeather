// Open-Meteo Air Quality API (CAMS, keyless): US/European AQI,
// per-pollutant AQI + concentrations, dust, aerosol optical depth,
// UV, ammonia (Europe), pollen species (Europe; null elsewhere).

export interface Pollutant {
  key: string;
  label: string;
  concentration: number | null; // µg/m³
  aqi: number | null; // US AQI for this pollutant
}

export interface AirQuality {
  usAqi: number | null;
  europeanAqi: number | null;
  pm25: number | null;
  ozone: number | null;
  /** Max of available pollen species, grains/m³ (Europe only). */
  pollen: number | null;
  pollenSpecies: Array<{ name: string; value: number }>;
  pollutants: Pollutant[];
  dust: number | null; // µg/m³
  aerosolOpticalDepth: number | null;
  uvIndex: number | null;
  ammonia: number | null; // µg/m³, Europe only
  hourlyAqi: Array<{ time: string; aqi: number | null }>;
  time: string | null;
}

export const AQ_CURRENT_VARS = [
  'us_aqi', 'european_aqi',
  'pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide', 'sulphur_dioxide', 'carbon_monoxide',
  'us_aqi_pm2_5', 'us_aqi_pm10', 'us_aqi_ozone', 'us_aqi_nitrogen_dioxide',
  'us_aqi_sulphur_dioxide', 'us_aqi_carbon_monoxide',
  'dust', 'aerosol_optical_depth', 'uv_index', 'ammonia',
  'alder_pollen', 'birch_pollen', 'grass_pollen', 'mugwort_pollen', 'olive_pollen', 'ragweed_pollen',
].join(',');

const POLLUTANTS: Array<{ key: string; label: string; conc: string; aqi: string }> = [
  { key: 'pm25', label: 'PM2.5', conc: 'pm2_5', aqi: 'us_aqi_pm2_5' },
  { key: 'pm10', label: 'PM10', conc: 'pm10', aqi: 'us_aqi_pm10' },
  { key: 'ozone', label: 'Ozone (O₃)', conc: 'ozone', aqi: 'us_aqi_ozone' },
  { key: 'no2', label: 'Nitrogen dioxide (NO₂)', conc: 'nitrogen_dioxide', aqi: 'us_aqi_nitrogen_dioxide' },
  { key: 'so2', label: 'Sulphur dioxide (SO₂)', conc: 'sulphur_dioxide', aqi: 'us_aqi_sulphur_dioxide' },
  { key: 'co', label: 'Carbon monoxide (CO)', conc: 'carbon_monoxide', aqi: 'us_aqi_carbon_monoxide' },
];

const POLLEN_SPECIES: Array<{ key: string; name: string }> = [
  { key: 'alder_pollen', name: 'Alder' },
  { key: 'birch_pollen', name: 'Birch' },
  { key: 'grass_pollen', name: 'Grass' },
  { key: 'mugwort_pollen', name: 'Mugwort' },
  { key: 'olive_pollen', name: 'Olive' },
  { key: 'ragweed_pollen', name: 'Ragweed' },
];

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Parse Open-Meteo air-quality response; nulls stay null (species and
 *  ammonia are Europe-only, US pollen comes from the TWC card). */
export function parseAirQuality(raw: unknown): AirQuality {
  const r = (raw ?? {}) as {
    current?: Record<string, unknown>;
    hourly?: { time?: string[]; us_aqi?: Array<number | null> };
  };
  const c = r.current ?? {};
  const pollenSpecies = POLLEN_SPECIES.flatMap(({ key, name }) => {
    const value = num(c[key]);
    return value == null ? [] : [{ name, value }];
  }).sort((a, b) => b.value - a.value);
  const time = typeof c.time === 'string' ? c.time : null;
  const hourlyTimes = r.hourly?.time ?? [];
  const hourlyValues = r.hourly?.us_aqi ?? [];
  let start = 0;
  if (time) {
    const hour = time.slice(0, 13);
    hourlyTimes.forEach((t, i) => {
      if (t.slice(0, 13) <= hour) start = i;
    });
  }
  return {
    usAqi: num(c.us_aqi),
    europeanAqi: num(c.european_aqi),
    pm25: num(c.pm2_5),
    ozone: num(c.ozone),
    pollen: pollenSpecies.length ? Math.max(...pollenSpecies.map((s) => s.value)) : null,
    pollenSpecies,
    pollutants: POLLUTANTS.map((p) => ({
      key: p.key,
      label: p.label,
      concentration: num(c[p.conc]),
      aqi: num(c[p.aqi]),
    })).filter((p) => p.concentration != null || p.aqi != null),
    dust: num(c.dust),
    aerosolOpticalDepth: num(c.aerosol_optical_depth),
    uvIndex: num(c.uv_index),
    ammonia: num(c.ammonia),
    hourlyAqi: hourlyTimes.slice(start, start + 24).map((t, i) => ({
      time: t,
      aqi: num(hourlyValues[start + i]),
    })),
    time,
  };
}
