// NWS CAP alert parser: turns verbose, often combined-product alert text
// into compact, per-event sections without dropping safety information.
//
// NWS quirks handled:
// - Combined products: several alerts share one identical description whose
//   WHAT/WHEN sections contain one "For the <Event>, ..." sentence each.
// - Headline duplicates event + issued/until + office; we drop it entirely
//   and build our own summary line from structured fields.
// - `expires` is when the message expires, `ends` is when the event ends;
//   the user-facing "until" must prefer `ends`.
// - Sections are "* LABEL..." blocks (WHAT/WHERE/WHEN/IMPACTS/ADDITIONAL
//   DETAILS, convective HAZARD/SOURCE/IMPACT, PRECAUTIONARY/PREPAREDNESS
//   ACTIONS...). Text before the first section is the summary preamble.
import type { WeatherAlert } from './api';

export interface AlertSection {
  label: string;
  text: string;
  /** True when this section was shortened; full text is in the raw toggle. */
  truncated?: boolean;
  /** True when identical across a combined-product group (show once). */
  shared?: boolean;
}

export interface ParsedAlert {
  id: string;
  event: string;
  severity: string;
  urgency: string;
  certainty: string;
  /** Event end (ends ?? expires), ISO string. */
  until: string | null;
  onset: string | null;
  area: string;
  senderName: string;
  /** "Coastal Flood Warning · Severe · until Sat 3:00 PM · San Francisco" */
  summaryLine: string;
  /** One-line "what" for compact banners. */
  whatLine: string;
  sections: AlertSection[];
  /** Safety instructions, never dropped; may be shared across a group. */
  instruction: string | null;
  instructionShared: boolean;
  /** Chips from CAP parameters, e.g. "Wind gusts 70 mph". */
  facts: string[];
  /** Group id when this alert shares a combined product with others. */
  groupId: string | null;
  raw: { headline: string; description: string; instruction: string | null };
}

// "* WHAT..." in watch/advisory products; bare "HAZARD..." at line start
// in convective warnings.
const SECTION_RE = /(?:^|\n)\s*(?:\*\s*)?([A-Z][A-Z0-9 /&'-]{1,60}?)\.\.\./g;

/** Collapse NWS hard line wraps and runs of whitespace. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Split into sentences, tolerating decimals and common abbreviations. */
export function splitSentences(text: string): string[] {
  const protectedText = text
    .replace(/(\d)\.(\d)/g, '$1\u0001$2')
    .replace(/\b(St|Mt|Ft|No|approx|e\.g|i\.e)\./gi, '$1\u0001');
  return protectedText
    .split(/(?<=[.!?])\s+(?=[A-Z(*])/)
    .map((s) => s.replace(/\u0001/g, '.').trim())
    .filter(Boolean);
}

export function parseSections(description: string): AlertSection[] {
  const text = description.replace(/\r\n?/g, '\n');
  const sections: AlertSection[] = [];
  const matches = [...text.matchAll(SECTION_RE)];
  if (matches.length === 0) {
    const body = normalizeText(text);
    return body ? [{ label: 'Details', text: body }] : [];
  }
  const preamble = normalizeText(text.slice(0, matches[0].index));
  if (preamble) sections.push({ label: 'Summary', text: preamble });
  matches.forEach((m, i) => {
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
    const body = normalizeText(text.slice(start, end));
    if (body) sections.push({ label: titleCaseLabel(m[1].trim()), text: body });
  });
  return sections;
}

function titleCaseLabel(label: string): string {
  const known: Record<string, string> = {
    WHAT: 'What',
    WHERE: 'Where',
    WHEN: 'When',
    IMPACTS: 'Impacts',
    IMPACT: 'Impact',
    HAZARD: 'Hazard',
    SOURCE: 'Source',
    'ADDITIONAL DETAILS': 'Additional details',
    'PRECAUTIONARY/PREPAREDNESS ACTIONS': 'Precautionary actions',
  };
  return known[label] ?? label.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * In combined products, WHAT/WHEN hold one "For the <Event>, ..." sentence
 * per product. Keep only this event's sentence(s); keep everything when the
 * phrasing is absent or no sentence matches this event.
 */
export function extractForEvent(text: string, event: string): string {
  const parts = text.split(/(?=For the [A-Z][^,.]{2,60},)/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2 || !parts.some((p) => p.startsWith('For the '))) return text;
  const mine = parts.filter((p) => {
    const m = p.match(/^For the ([^,]+),/);
    return m && normalizeEvent(m[1]) === normalizeEvent(event);
  });
  if (mine.length === 0) return text;
  return mine
    .map((p) => p.replace(/^For the [^,]+,\s*/, ''))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function normalizeEvent(s: string): string {
  return s.toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
}

const BOILERPLATE = [
  /this is a long range forecast/i,
  /please monitor (the )?latest forecasts/i,
  /stay tuned to noaa weather radio/i,
];

/** Shorten ADDITIONAL DETAILS-style sections to the first sentences. */
export function shortenSection(section: AlertSection, maxSentences = 2): AlertSection {
  if (!/additional details/i.test(section.label)) return section;
  const sentences = splitSentences(section.text).filter(
    (s) => !BOILERPLATE.some((re) => re.test(s)),
  );
  if (sentences.length <= maxSentences) return { ...section, text: sentences.join(' ') };
  return { ...section, text: sentences.slice(0, maxSentences).join(' '), truncated: true };
}

export function trimArea(areaDesc: string, max = 3): string {
  const parts = areaDesc.split(';').map((p) => p.trim()).filter(Boolean);
  if (parts.length <= max) return parts.join(', ');
  return `${parts.slice(0, max).join(', ')} +${parts.length - max} more areas`;
}

export function untilLabel(iso: string | null, timezone?: string, now = new Date()): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const fmt = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en-US', { ...opts, timeZone: timezone }).format(d);
  const dayKey = (x: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(x);
  const time = fmt({ hour: 'numeric', minute: '2-digit' });
  if (dayKey(d) === dayKey(now)) return `until ${time} today`;
  const tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
  if (dayKey(d) === dayKey(tomorrow)) return `until ${time} tomorrow`;
  return `until ${fmt({ weekday: 'short' })} ${time}`;
}

function parameterFacts(alert: WeatherAlert): string[] {
  const p = alert.parameters ?? {};
  const facts: string[] = [];
  const first = (k: string) => p[k]?.[0]?.trim();
  if (first('maxWindGust')) facts.push(`Wind gusts ${first('maxWindGust')}`);
  if (first('maxHailSize')) facts.push(`Hail up to ${first('maxHailSize')}"`);
  if (first('tornadoDetection')) facts.push(`Tornado ${first('tornadoDetection')!.toLowerCase()}`);
  if (first('flashFloodDetection'))
    facts.push(`Flash flooding ${first('flashFloodDetection')!.toLowerCase()}`);
  if (first('waterspoutDetection'))
    facts.push(`Waterspout ${first('waterspoutDetection')!.toLowerCase()}`);
  if (first('snowSquallDetection'))
    facts.push(`Snow squall ${first('snowSquallDetection')!.toLowerCase()}`);
  return facts;
}

function parseOne(alert: WeatherAlert, timezone?: string): ParsedAlert {
  const until = alert.ends ?? alert.expires ?? null;
  const area = trimArea(alert.areaDesc ?? '');
  const sections = parseSections(alert.description ?? '')
    .map((s) =>
      /^(what|when)$/i.test(s.label) ? { ...s, text: extractForEvent(s.text, alert.event) } : s,
    )
    .map((s) => shortenSection(s));
  const what =
    sections.find((s) => /^(what|hazard|summary|details)$/i.test(s.label))?.text ?? '';
  const whatSentence = splitSentences(what)[0] ?? '';
  const summaryParts = [
    alert.event,
    alert.severity && alert.severity !== 'Unknown' ? alert.severity : null,
    untilLabel(until, timezone),
    area || null,
  ].filter(Boolean);
  return {
    id: alert.id,
    event: alert.event,
    severity: alert.severity ?? 'Unknown',
    urgency: alert.urgency ?? '',
    certainty: alert.certainty ?? '',
    until,
    onset: alert.onset ?? null,
    area,
    senderName: alert.senderName,
    summaryLine: summaryParts.join(' · '),
    whatLine: whatSentence,
    sections,
    instruction: alert.instruction ? normalizeText(alert.instruction) : null,
    instructionShared: false,
    facts: parameterFacts(alert),
    groupId: null,
    raw: {
      headline: alert.headline ?? '',
      description: alert.description ?? '',
      instruction: alert.instruction ?? null,
    },
  };
}

/**
 * Parse a set of alerts, marking sections/instructions that are identical
 * across a combined-product group as shared so the UI shows them once.
 * Sorted most severe first.
 */
export function parseAlerts(alerts: WeatherAlert[], timezone?: string): ParsedAlert[] {
  const parsed = alerts.map((a) => parseOne(a, timezone));
  const groups = new Map<string, ParsedAlert[]>();
  for (const p of parsed) {
    const key = `${normalizeText(p.raw.description)}|${normalizeText(p.raw.instruction ?? '')}`;
    if (!p.raw.description) continue;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  let groupSeq = 0;
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const groupId = `group-${++groupSeq}`;
    // A section is shared when every member has identical label+text.
    const counts = new Map<string, number>();
    for (const m of members)
      for (const s of m.sections) counts.set(`${s.label}|${s.text}`, (counts.get(`${s.label}|${s.text}`) ?? 0) + 1);
    for (const m of members) {
      m.groupId = groupId;
      m.sections = m.sections.map((s) =>
        counts.get(`${s.label}|${s.text}`) === members.length ? { ...s, shared: true } : s,
      );
      if (m.instruction) m.instructionShared = true;
    }
  }
  const rank: Record<string, number> = { Extreme: 0, Severe: 1, Moderate: 2, Minor: 3, Unknown: 4 };
  return parsed.sort(
    (a, b) => (rank[a.severity] ?? 4) - (rank[b.severity] ?? 4) || a.event.localeCompare(b.event),
  );
}

/** Total characters the compact UI shows for a set of alerts (for reporting). */
export function compactCharCount(parsed: ParsedAlert[]): number {
  const seenShared = new Set<string>();
  let total = 0;
  for (const p of parsed) {
    total += p.summaryLine.length + p.whatLine.length;
    for (const s of p.sections) {
      const key = `${p.groupId}|${s.label}|${s.text}`;
      if (s.shared && seenShared.has(key)) continue;
      seenShared.add(key);
      total += s.label.length + s.text.length;
    }
    if (p.instruction && !(p.instructionShared && seenShared.has(`instr|${p.groupId}`))) {
      seenShared.add(`instr|${p.groupId}`);
      total += p.instruction.length;
    }
  }
  return total;
}
