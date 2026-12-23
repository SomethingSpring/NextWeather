import { describe, expect, it } from 'vitest';
import { isUkCoords, parseMetOfficeRss, parseMetOfficeValid, regionForCoords, severityForLevel } from './uk-alerts';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Met Office warnings for London &amp; South East England</title>
<item>
<title>Yellow warning of rain affecting London &amp; South East England</title>
<description>Heavy rain may lead to some flooding and disruption to travel. Valid from 1200 Fri 02 Jan to 2359 Fri 02 Jan</description>
<link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings</link>
<pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate>
</item>
<item>
<title>Amber warning of wind affecting London &amp; South East England</title>
<description><![CDATA[Damaging gusts likely. Valid from 0600 Sat 03 Jan 2026 to 1800 Sat 03 Jan 2026]]></description>
<link>https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings</link>
<pubDate>Thu, 01 Jan 2026 10:00:00 GMT</pubDate>
</item>
</channel></rss>`;

describe('UK coords + region mapping', () => {
  it('London maps to se, Edinburgh to dg, Belfast to ni, Cardiff to wl', () => {
    expect(regionForCoords(51.5074, -0.1278)?.code).toBe('se');
    expect(regionForCoords(55.9533, -3.1883)?.code).toBe('dg');
    expect(regionForCoords(54.5973, -5.9301)?.code).toBe('ni');
    expect(regionForCoords(51.4816, -3.1791)?.code).toBe('wl');
    expect(regionForCoords(53.4808, -2.2426)?.code).toBe('nw');
    expect(regionForCoords(60.15, -1.15)?.code).toBe('os');
  });
  it('excludes Dublin and non-UK', () => {
    expect(isUkCoords(53.3498, -6.2603)).toBe(false);
    expect(isUkCoords(39.7047, -105.0814)).toBe(false);
    expect(regionForCoords(48.8566, 2.3522)).toBeNull();
  });
});

describe('Met Office RSS parsing', () => {
  it('parses level, type, severity, valid period', () => {
    const alerts = parseMetOfficeRss(RSS, { code: 'se', name: 'London & South East England' });
    expect(alerts).toHaveLength(2);
    expect(alerts[0].event).toBe('Yellow warning of rain');
    expect(alerts[0].severity).toBe('Moderate');
    expect(alerts[0].areaDesc).toContain('(region)');
    expect(alerts[0].ends).toContain('T23:59');
    expect(alerts[1].event).toBe('Amber warning of wind');
    expect(alerts[1].severity).toBe('Severe');
    expect(alerts[1].senderName).toBe('Met Office');
  });
  it('empty feed parses to no alerts', () => {
    expect(parseMetOfficeRss('<rss><channel></channel></rss>', { code: 'UK', name: 'UK' })).toEqual([]);
  });
  it('severity mapping', () => {
    expect(severityForLevel('red')).toBe('Extreme');
    expect(severityForLevel('amber')).toBe('Severe');
    expect(severityForLevel('yellow')).toBe('Moderate');
  });
  it('valid-to without year rolls to next year when past', () => {
    const iso = parseMetOfficeValid('Valid from 1200 Thu 01 Jan to 2359 Thu 01 Jan', 'to', new Date('2026-12-23T00:00:00Z'));
    expect(iso?.startsWith('2027-01-01')).toBe(true);
  });
});
