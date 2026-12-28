import { describe, expect, it } from 'vitest';
import { heroSummaryRejectReason, validateHeroSummary } from './hero-summary';

const facts = {
  place: 'Lakewood, CO',
  currentTempF: 20.7,
  feelsLikeF: 12.1,
  next24HighF: 34,
  next24LowF: 18,
  maxPrecipChancePct: 10,
  precipNext24In: 0,
};

describe('validateHeroSummary', () => {
  it('accepts a summary whose numbers trace to facts (rounded ok)', () => {
    const text =
      'It is 21°F in Lakewood, feeling like 12°F. The next 24 hours reach a high near 34°F with a low around 18°F and little precipitation expected.';
    expect(validateHeroSummary(text, facts)).toBe(text);
  });

  it('rejects invented numbers, links, markup, and bloat', () => {
    expect(heroSummaryRejectReason('It is 99°F and sunny all day long today outside.', facts)).toContain('not in the facts');
    expect(heroSummaryRejectReason('See https://example.com for the full forecast today please.', facts)).toBe('contains a link');
    expect(heroSummaryRejectReason('**Cold** today with a high near 34°F and low 18°F tonight.', facts)).toBe('contains markup');
    expect(heroSummaryRejectReason('Cold. '.repeat(120), facts)).toBe('too long');
    expect(validateHeroSummary('', facts)).toBeNull();
    expect(validateHeroSummary(null, facts)).toBeNull();
  });
});
