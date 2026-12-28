// Validation for the hero Granite summary, mirroring the alert-summary
// checks: model output is untrusted until it passes. Facts are fetched
// server-side; every number in the output must trace to those facts.

export const HERO_SUMMARY_MAX_CHARS = 600;

function factNumbers(facts: Record<string, unknown>): number[] {
  const out: number[] = [];
  for (const value of Object.values(facts)) {
    if (typeof value === 'number' && Number.isFinite(value)) out.push(value);
  }
  return out;
}

/** Why hero model output was rejected, for a corrective retry. */
export function heroSummaryRejectReason(
  raw: string | null | undefined,
  facts: Record<string, unknown>,
): string | null {
  if (!raw?.trim()) return 'empty';
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 30) return 'too short';
  if (text.length > HERO_SUMMARY_MAX_CHARS) return 'too long';
  if (/https?:\/\/|www\.|\[[^\]]+\]\([^)]+\)/.test(text)) return 'contains a link';
  if (/[*_`#>]/.test(text)) return 'contains markup';
  if (/\b(ignore|disregard|system prompt|instructions?)\b/i.test(text)) return 'instruction-like text';
  // Sentence terminators only: decimal points in temperatures
  // (48.1°F) must not count as sentence breaks.
  const sentences = text.split(/[.!?]+(?=\s|$)/).filter((part) => part.trim().length > 0);
  if (sentences.length > 4) return 'too many sentences';
  const allowed = factNumbers(facts);
  // "next 24 hours" is a fixed phrase, not a forecast number.
  allowed.push(24);
  // Clock times and calendar dates are framing, not forecast numbers.
  const scrubbed = text
    .replace(/\b\d{1,2}:\d{2}\s*(?:AM|PM)?\b/gi, ' ')
    .replace(/\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,\s*\d{4})?\b/gi, ' ')
    .replace(/\b20\d{2}\b/g, ' ');
  const numbers = scrubbed.match(/-?\d+(?:\.\d+)?/g) ?? [];
  for (const token of numbers) {
    const value = Number(token);
    const traces = allowed.some(
      (fact) => Math.abs(fact - value) <= 0.6 || (fact !== 0 && Math.abs(fact - value) / Math.abs(fact) <= 0.02),
    );
    if (!traces) return `number ${token} is not in the facts`;
  }
  return null;
}

export function validateHeroSummary(
  raw: string | null | undefined,
  facts: Record<string, unknown>,
): string | null {
  if (heroSummaryRejectReason(raw, facts)) return null;
  return raw!
    .replace(/^\s*(summary|ai summary)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}
