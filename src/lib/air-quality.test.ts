import { describe, expect, it } from 'vitest';
import { parseAirQuality } from './air-quality';

const BERLIN = {
  current: {
    time: '2026-12-23T17:00',
    us_aqi: 42,
    european_aqi: 31,
    pm2_5: 9.4,
    pm10: 14.2,
    ozone: 38,
    nitrogen_dioxide: 21,
    sulphur_dioxide: 3.1,
    carbon_monoxide: 210,
    us_aqi_pm2_5: 39,
    us_aqi_pm10: 13,
    us_aqi_ozone: 35,
    us_aqi_nitrogen_dioxide: 20,
    us_aqi_sulphur_dioxide: 4,
    us_aqi_carbon_monoxide: 2,
    dust: 1.2,
    aerosol_optical_depth: 0.14,
    uv_index: 0.4,
    ammonia: 2.8,
    alder_pollen: 3,
    birch_pollen: 12,
    grass_pollen: 1,
    mugwort_pollen: null,
    olive_pollen: 0,
    ragweed_pollen: 0.5,
  },
  hourly: {
    time: Array.from({ length: 48 }, (_, i) => `2026-12-${23 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`),
    us_aqi: Array.from({ length: 48 }, (_, i) => 30 + i),
  },
};

const LAKEWOOD = {
  current: {
    time: '2026-12-23T11:00',
    us_aqi: 34,
    european_aqi: 22,
    pm2_5: 8,
    pm10: 11,
    ozone: 40,
    nitrogen_dioxide: 9,
    sulphur_dioxide: 1,
    carbon_monoxide: 180,
    us_aqi_pm2_5: 33,
    us_aqi_pm10: 10,
    us_aqi_ozone: 37,
    us_aqi_nitrogen_dioxide: 8,
    us_aqi_sulphur_dioxide: 1,
    us_aqi_carbon_monoxide: 2,
    dust: 0.6,
    aerosol_optical_depth: 0.08,
    uv_index: 2.1,
    ammonia: null,
    alder_pollen: null,
    birch_pollen: null,
    grass_pollen: null,
    mugwort_pollen: null,
    olive_pollen: null,
    ragweed_pollen: null,
  },
  hourly: { time: ['2026-12-23T11:00'], us_aqi: [34] },
};

describe('parseAirQuality', () => {
  it('Europe: species present, sorted, nulls dropped', () => {
    const aq = parseAirQuality(BERLIN);
    expect(aq.usAqi).toBe(42);
    expect(aq.europeanAqi).toBe(31);
    expect(aq.pollutants).toHaveLength(6);
    expect(aq.pollutants[0]).toEqual({ key: 'pm25', label: 'PM2.5', concentration: 9.4, aqi: 39 });
    expect(aq.pollenSpecies.map((s) => s.name)).toEqual(['Birch', 'Alder', 'Grass', 'Ragweed', 'Olive']);
    expect(aq.pollen).toBe(12);
    expect(aq.ammonia).toBe(2.8);
  });
  it('US: pollen species empty, ammonia null, pollutants kept', () => {
    const aq = parseAirQuality(LAKEWOOD);
    expect(aq.pollenSpecies).toEqual([]);
    expect(aq.pollen).toBeNull();
    expect(aq.ammonia).toBeNull();
    expect(aq.pollutants).toHaveLength(6);
    expect(aq.uvIndex).toBe(2.1);
  });
  it('hourly AQI starts at current hour, 24 points', () => {
    const aq = parseAirQuality(BERLIN);
    expect(aq.hourlyAqi).toHaveLength(24);
    expect(aq.hourlyAqi[0]).toEqual({ time: '2026-12-23T17:00', aqi: 47 });
  });
  it('empty payload is all-null, never throws', () => {
    const aq = parseAirQuality({});
    expect(aq.usAqi).toBeNull();
    expect(aq.pollutants).toEqual([]);
    expect(aq.hourlyAqi).toEqual([]);
  });
});
