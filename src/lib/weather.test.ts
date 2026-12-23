import { describe, expect, it } from 'vitest';
import {
  aqiInfo,
  convertTemp,
  convertWind,
  daylightLabel,
  fToC,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatVisibility,
  hourLabel,
  isRainCode,
  isSnowCode,
  longDateLabel,
  moonLitPath,
  moonPhase,
  pressureTrend,
  snowfallToInches,
  summarizeNext24,
  timeLabel,
  uvLabel,
  weatherCodeInfo,
  windDirection,
  type SummaryHour,
} from './weather';

describe('weatherCodeInfo', () => {
  it('maps clear day/night', () => {
    expect(weatherCodeInfo(0, true)).toEqual({ label: 'Clear sky', icon: 'sun' });
    expect(weatherCodeInfo(0, false).icon).toBe('moon');
  });
  it('maps snow, rain, thunder, fog', () => {
    expect(weatherCodeInfo(73).label).toBe('Snow');
    expect(weatherCodeInfo(86).icon).toBe('snow');
    expect(weatherCodeInfo(63).icon).toBe('rain');
    expect(weatherCodeInfo(95).icon).toBe('thunder');
    expect(weatherCodeInfo(45).icon).toBe('fog');
    expect(weatherCodeInfo(2).icon).toBe('partly');
    expect(weatherCodeInfo(3).label).toBe('Overcast');
  });
  it('handles unknown and null codes', () => {
    expect(weatherCodeInfo(999).label).toBe('Unknown conditions');
    expect(weatherCodeInfo(null).icon).toBe('cloud');
    expect(weatherCodeInfo(undefined).icon).toBe('cloud');
  });
  it('classifies snow vs rain codes', () => {
    expect(isSnowCode(71)).toBe(true);
    expect(isSnowCode(85)).toBe(true);
    expect(isSnowCode(61)).toBe(false);
    expect(isRainCode(61)).toBe(true);
    expect(isRainCode(95)).toBe(true);
    expect(isRainCode(0)).toBe(false);
    expect(isRainCode(null)).toBe(false);
  });
});

describe('unit conversion', () => {
  it('converts F to C at known points', () => {
    expect(fToC(32)).toBe(0);
    expect(fToC(212)).toBe(100);
    expect(convertTemp(26, 'metric')).toBe(-3);
    expect(convertTemp(26, 'imperial')).toBe(26);
    expect(convertTemp(null, 'metric')).toBeNull();
  });
  it('formats temps with placeholder for missing', () => {
    expect(formatTemp(72.4, 'imperial')).toBe('72°');
    expect(formatTemp(null, 'imperial')).toBe('--');
  });
  it('converts wind mph to km/h', () => {
    expect(convertWind(10, 'metric')).toBe(16);
    expect(convertWind(10, 'imperial')).toBe(10);
  });
  it('formats precip in inches and mm', () => {
    expect(formatPrecip(0.1, 'imperial')).toBe('0.10 in');
    expect(formatPrecip(0.1, 'metric')).toBe('2.5 mm');
    expect(formatPrecip(1, 'metric')).toBe('25 mm');
    expect(formatPrecip(null, 'imperial')).toBe('--');
  });
  it('normalizes snowfall units to inches', () => {
    expect(snowfallToInches(2.54, 'cm')).toBeCloseTo(1);
    expect(snowfallToInches(25.4, 'mm')).toBeCloseTo(1);
    expect(snowfallToInches(1.5, 'inch')).toBe(1.5);
    expect(snowfallToInches(null, 'cm')).toBeNull();
  });
  it('formats pressure and visibility', () => {
    expect(formatPressure(1013.25, 'imperial')).toBe('29.92 inHg');
    expect(formatPressure(1013.25, 'metric')).toBe('1013 hPa');
    expect(formatVisibility(16093.44, 'imperial')).toBe('10 mi');
    expect(formatVisibility(5000, 'metric')).toBe('5.0 km');
  });
});

describe('labels', () => {
  it('compass directions wrap', () => {
    expect(windDirection(0)).toBe('N');
    expect(windDirection(90)).toBe('E');
    expect(windDirection(180)).toBe('S');
    expect(windDirection(360)).toBe('N');
    expect(windDirection(-90)).toBe('W');
    expect(windDirection(null)).toBe('--');
  });
  it('UV and AQI bands', () => {
    expect(uvLabel(1)).toBe('Low');
    expect(uvLabel(5)).toBe('Moderate');
    expect(uvLabel(9)).toBe('Very high');
    expect(aqiInfo(34).label).toBe('Good');
    expect(aqiInfo(80).label).toBe('Moderate');
    expect(aqiInfo(175).label).toBe('Unhealthy');
    expect(aqiInfo(null).label).toBe('Unavailable');
  });
  it('hour and time labels use wall-clock strings', () => {
    expect(hourLabel('2026-12-22T00:00')).toBe('12 AM');
    expect(hourLabel('2026-12-22T13:00')).toBe('1 PM');
    expect(timeLabel('2026-12-22T07:18')).toBe('7:18 AM');
    expect(timeLabel('2026-12-22T16:40')).toBe('4:40 PM');
  });
  it('daylight duration', () => {
    expect(daylightLabel('2026-12-22T07:18', '2026-12-22T16:40')).toBe('9h 22m');
    expect(daylightLabel('bad', '2026-12-22T16:40')).toBe('--');
  });
  it('pressure trend', () => {
    expect(pressureTrend([1010, 1012, 1015])).toBe('Rising');
    expect(pressureTrend([1015, 1010])).toBe('Falling');
    expect(pressureTrend([1013, 1013.4])).toBe('Steady');
    expect(pressureTrend([null])).toBe('Steady');
  });
});

describe('moonPhase', () => {
  it('known new moon reads as new with low illumination', () => {
    const m = moonPhase(new Date(Date.UTC(2000, 0, 6, 18, 14)));
    expect(m.name).toBe('New moon');
    expect(m.illumination).toBeLessThan(0.05);
  });
  it('half a synodic month later reads as full', () => {
    const m = moonPhase(new Date(Date.UTC(2000, 0, 21, 12, 0)));
    expect(m.name).toBe('Full moon');
    expect(m.illumination).toBeGreaterThan(0.9);
  });
  it('next full/new moon land half a cycle apart', () => {
    const m = moonPhase(new Date(Date.UTC(2000, 0, 6, 18, 14))); // new moon
    expect(m.waxing).toBe(true);
    const toFull = (m.nextFullMoon.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    expect(toFull).toBeCloseTo(14.77, 1);
    const toNew = (m.nextNewMoon.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    expect(toNew).toBeCloseTo(29.53, 1);
  });
  it('lit path mirrors waxing/waning and quarters are straight', () => {
    expect(moonLitPath(48, 48, 40, 0.25)).toContain('A 0.01 40'); // first quarter terminator
    expect(moonLitPath(48, 48, 40, 0.1)).toContain('0 0 1 48 88'); // waxing right limb
    expect(moonLitPath(48, 48, 40, 0.9)).toContain('0 0 0 48 88'); // waning left limb
  });
  it('waxing gibbous before full', () => {
    // 2026-12-22: full moon was expected around Dec 23 per mockup seed data.
    const m = moonPhase(new Date(Date.UTC(2026, 11, 22, 19, 0)));
    expect(['Waxing gibbous', 'Full moon']).toContain(m.name);
    expect(m.illumination).toBeGreaterThan(0.8);
  });
});

function hour(partial: Partial<SummaryHour>, iso: string): SummaryHour {
  return {
    time: iso,
    tempF: 30,
    precipProb: 0,
    precipIn: 0,
    snowfallIn: 0,
    weatherCode: 3,
    windGustMph: 8,
    cloudCover: 80,
    ...partial,
  };
}

describe('summarizeNext24', () => {
  it('dry day mentions dry, high and low', () => {
    const hours = Array.from({ length: 24 }, (_, i) =>
      hour({ tempF: 30 + Math.sin(i / 4) * 10, precipProb: 5 }, `2026-12-24T${String(i).padStart(2, '0')}:00`),
    );
    const s = summarizeNext24(hours);
    expect(s).toContain('Dry for the next 24 hours');
    expect(s).toContain('High near');
    expect(s).toContain('low near');
  });

  it('snow onset with amount and gusts', () => {
    const hours = Array.from({ length: 24 }, (_, i) =>
      hour(
        {
          tempF: 28 - i * 0.4,
          precipProb: i >= 8 ? 70 : 10,
          snowfallIn: i >= 8 && i < 16 ? 0.3 : 0,
          weatherCode: i >= 8 ? 73 : 3,
          windGustMph: i === 12 ? 34 : 10,
        },
        `2026-12-22T${String((12 + i) % 24).padStart(2, '0')}:00`,
      ),
    );
    const s = summarizeNext24(hours);
    expect(s).toContain('Snow starting');
    expect(s).toContain('8 PM');
    expect(s).toContain('in total');
    expect(s).toContain('gusts to 34 mph');
  });

  it('small chance wording and metric conversion', () => {
    const hours = Array.from({ length: 24 }, (_, i) =>
      hour({ tempF: 50, precipProb: 25 }, `2026-12-24T${String(i).padStart(2, '0')}:00`),
    );
    expect(summarizeNext24(hours)).toContain('small chance (25%)');
    expect(summarizeNext24(hours, 'metric')).toContain('10°');
  });

  it('next-day low reads as tomorrow morning, not this morning', () => {
    const hours = Array.from({ length: 24 }, (_, i) => {
      const day = i < 12 ? '2026-12-22' : '2026-12-23';
      const h = (12 + i) % 24;
      return hour({ tempF: i === 20 ? 8 : 28, precipProb: 5 }, `${day}T${String(h).padStart(2, '0')}:00`);
    });
    const s = summarizeNext24(hours);
    expect(s).toContain('low near 8° tomorrow morning');
    expect(s).not.toContain('this morning');
  });

  it('empty input is honest', () => {
    expect(summarizeNext24([])).toContain('unavailable');
  });
});

describe('longDateLabel', () => {
  it('full month name, day, year', () => {
    expect(longDateLabel('1999-01-12')).toBe('January 12, 1999');
    expect(longDateLabel('2026-12-23')).toBe('December 23, 2026');
  });
});
