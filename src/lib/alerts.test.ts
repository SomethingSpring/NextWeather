import { describe, expect, it } from 'vitest';
import { compactCharCount, extractForEvent, parseAlerts, parseSections } from './alerts';
import type { WeatherAlert } from './api';

// Real combined product from api.weather.gov for San Francisco,
// 2026-12-23: three alerts sharing one identical description/instruction.
const SF: WeatherAlert[] = [
  {
    "id": "sf",
    "event": "Coastal Flood Warning",
    "headline": "Coastal Flood Warning issued December 23 at 4:45AM PST until December 26 at 3:00PM PST by NWS San Francisco CA",
    "severity": "Severe",
    "urgency": "Expected",
    "certainty": "Likely",
    "expires": "2026-12-23T12:00:00-08:00",
    "ends": "2026-12-26T15:00:00-08:00",
    "onset": "2026-12-23T12:00:00-08:00",
    "areaDesc": "San Francisco",
    "description": "* WHAT...For the Coastal Flood Advisory, Up to 2 ft of\ninundation above ground level is possible in low-lying areas\nnear shorelines and tidal waterways. For the Beach Hazards\nStatement, An increased risk for sneaker waves and strong rip\ncurrents with breaking waves of 13 to 18 ft. For the Coastal\nFlood Warning, Significant coastal flooding with up to 2.5\nfeet of inundation above ground level is possible in low-lying\nareas near shorelines and tidal waterways.\n\n* WHERE...San Francisco County.\n\n* WHEN...For the Coastal Flood Advisory, until noon PST\nWednesday. For the Beach Hazards Statement, through late\nWednesday night. For the Coastal Flood Warning, from noon\nWednesday to noon PST Saturday.\n\n* IMPACTS...High tides will result in flooding of low-lying\ninfrastructure, numerous road closures, and coastal erosion.\nRising tides will bring water and waves farther up the beach\nthan normal, restricting escape from beaches and coastal\nareas. Waves can sweep across the shoreline without warning,\npulling people into the sea from beaches, jetties, and rocks.\n\n* ADDITIONAL DETAILS...At the San Francisco tidal gauge, high\ntide is expected to be 2.0 ft above normal (7.8 ft MLLW) at\n9:46 AM Wednesday, 2.4 ft above normal (8.2 ft MLLW) at 10:37\nAM Thursday, 2.4 ft above normal (8.2 ft MLLW) at 11:30 AM\nFriday, 2.6 ft above normal (8.4 ft MLLW) at 12:24 PM\nSaturday, 1.3 ft above normal (7.1 ft MLLW) at 1:20 pm Sunday,\nand 1.2 ft above normal (7.0 ft MLLW) at 2:20 pm Monday. These\npredictions include between 1 and 1.5 ft of surge that will\nenhance the astronomical tide and flooding threat. High tide\nvaries up to 90 minutes earlier or later along the Pacific\nCoast and through the San Francisco Bay, respectively. This is\nstill a long range forecast and it will change as we get\ncloser to the event due to pressure, storm track, wind, etc.",
    "instruction": "Take the necessary actions to protect flood-prone property. If\ntravel is required, do not drive around barricades or through\nwater of unknown depth.\n\nStay off of jetties, piers, rocks, and other waterside\ninfrastructure. Remain out of the water to avoid hazardous surf\nand NEVER turn your back on the ocean. Monitor local weather,\nsurf and tide forecasts at www.weather.gov/mtr.",
    "senderName": "NWS San Francisco CA"
  },
  {
    "id": "sf",
    "event": "Beach Hazards Statement",
    "headline": "Beach Hazards Statement issued December 23 at 4:45AM PST until December 24 at 3:00AM PST by NWS San Francisco CA",
    "severity": "Moderate",
    "urgency": "Expected",
    "certainty": "Likely",
    "expires": "2026-12-23T12:00:00-08:00",
    "ends": "2026-12-24T03:00:00-08:00",
    "onset": "2026-12-23T04:45:00-08:00",
    "areaDesc": "San Francisco",
    "description": "* WHAT...For the Coastal Flood Advisory, Up to 2 ft of\ninundation above ground level is possible in low-lying areas\nnear shorelines and tidal waterways. For the Beach Hazards\nStatement, An increased risk for sneaker waves and strong rip\ncurrents with breaking waves of 13 to 18 ft. For the Coastal\nFlood Warning, Significant coastal flooding with up to 2.5\nfeet of inundation above ground level is possible in low-lying\nareas near shorelines and tidal waterways.\n\n* WHERE...San Francisco County.\n\n* WHEN...For the Coastal Flood Advisory, until noon PST\nWednesday. For the Beach Hazards Statement, through late\nWednesday night. For the Coastal Flood Warning, from noon\nWednesday to noon PST Saturday.\n\n* IMPACTS...High tides will result in flooding of low-lying\ninfrastructure, numerous road closures, and coastal erosion.\nRising tides will bring water and waves farther up the beach\nthan normal, restricting escape from beaches and coastal\nareas. Waves can sweep across the shoreline without warning,\npulling people into the sea from beaches, jetties, and rocks.\n\n* ADDITIONAL DETAILS...At the San Francisco tidal gauge, high\ntide is expected to be 2.0 ft above normal (7.8 ft MLLW) at\n9:46 AM Wednesday, 2.4 ft above normal (8.2 ft MLLW) at 10:37\nAM Thursday, 2.4 ft above normal (8.2 ft MLLW) at 11:30 AM\nFriday, 2.6 ft above normal (8.4 ft MLLW) at 12:24 PM\nSaturday, 1.3 ft above normal (7.1 ft MLLW) at 1:20 pm Sunday,\nand 1.2 ft above normal (7.0 ft MLLW) at 2:20 pm Monday. These\npredictions include between 1 and 1.5 ft of surge that will\nenhance the astronomical tide and flooding threat. High tide\nvaries up to 90 minutes earlier or later along the Pacific\nCoast and through the San Francisco Bay, respectively. This is\nstill a long range forecast and it will change as we get\ncloser to the event due to pressure, storm track, wind, etc.",
    "instruction": "Take the necessary actions to protect flood-prone property. If\ntravel is required, do not drive around barricades or through\nwater of unknown depth.\n\nStay off of jetties, piers, rocks, and other waterside\ninfrastructure. Remain out of the water to avoid hazardous surf\nand NEVER turn your back on the ocean. Monitor local weather,\nsurf and tide forecasts at www.weather.gov/mtr.",
    "senderName": "NWS San Francisco CA"
  },
  {
    "id": "sf",
    "event": "Coastal Flood Advisory",
    "headline": "Coastal Flood Advisory issued December 23 at 4:45AM PST until December 23 at 12:00PM PST by NWS San Francisco CA",
    "severity": "Minor",
    "urgency": "Expected",
    "certainty": "Likely",
    "expires": "2026-12-23T12:00:00-08:00",
    "ends": "2026-12-23T12:00:00-08:00",
    "onset": "2026-12-23T04:45:00-08:00",
    "areaDesc": "San Francisco",
    "description": "* WHAT...For the Coastal Flood Advisory, Up to 2 ft of\ninundation above ground level is possible in low-lying areas\nnear shorelines and tidal waterways. For the Beach Hazards\nStatement, An increased risk for sneaker waves and strong rip\ncurrents with breaking waves of 13 to 18 ft. For the Coastal\nFlood Warning, Significant coastal flooding with up to 2.5\nfeet of inundation above ground level is possible in low-lying\nareas near shorelines and tidal waterways.\n\n* WHERE...San Francisco County.\n\n* WHEN...For the Coastal Flood Advisory, until noon PST\nWednesday. For the Beach Hazards Statement, through late\nWednesday night. For the Coastal Flood Warning, from noon\nWednesday to noon PST Saturday.\n\n* IMPACTS...High tides will result in flooding of low-lying\ninfrastructure, numerous road closures, and coastal erosion.\nRising tides will bring water and waves farther up the beach\nthan normal, restricting escape from beaches and coastal\nareas. Waves can sweep across the shoreline without warning,\npulling people into the sea from beaches, jetties, and rocks.\n\n* ADDITIONAL DETAILS...At the San Francisco tidal gauge, high\ntide is expected to be 2.0 ft above normal (7.8 ft MLLW) at\n9:46 AM Wednesday, 2.4 ft above normal (8.2 ft MLLW) at 10:37\nAM Thursday, 2.4 ft above normal (8.2 ft MLLW) at 11:30 AM\nFriday, 2.6 ft above normal (8.4 ft MLLW) at 12:24 PM\nSaturday, 1.3 ft above normal (7.1 ft MLLW) at 1:20 pm Sunday,\nand 1.2 ft above normal (7.0 ft MLLW) at 2:20 pm Monday. These\npredictions include between 1 and 1.5 ft of surge that will\nenhance the astronomical tide and flooding threat. High tide\nvaries up to 90 minutes earlier or later along the Pacific\nCoast and through the San Francisco Bay, respectively. This is\nstill a long range forecast and it will change as we get\ncloser to the event due to pressure, storm track, wind, etc.",
    "instruction": "Take the necessary actions to protect flood-prone property. If\ntravel is required, do not drive around barricades or through\nwater of unknown depth.\n\nStay off of jetties, piers, rocks, and other waterside\ninfrastructure. Remain out of the water to avoid hazardous surf\nand NEVER turn your back on the ocean. Monitor local weather,\nsurf and tide forecasts at www.weather.gov/mtr.",
    "senderName": "NWS San Francisco CA"
  }
];

const TORNADO: WeatherAlert = {
  id: 'tor1',
  event: 'Tornado Warning',
  headline: 'Tornado Warning issued June 1 at 3:12PM CDT until June 1 at 3:45PM CDT by NWS Denver CO',
  severity: 'Extreme',
  urgency: 'Immediate',
  certainty: 'Observed',
  expires: '2026-06-01T15:45:00-05:00',
  ends: '2026-06-01T15:45:00-05:00',
  areaDesc: 'Adams; Arapahoe; Denver',
  parameters: { tornadoDetection: ['OBSERVED'], maxHailSize: ['1.75'] },
  description:
    'At 312 PM MDT, a confirmed tornado was located near Commerce City,\nmoving northeast at 25 mph.\n\nHAZARD...Damaging tornado and quarter size hail.\n\nSOURCE...Weather spotters confirmed tornado.\n\nIMPACT...Flying debris will be dangerous to those caught without\nshelter.',
  instruction: 'TAKE COVER NOW! Move to a basement or interior room.',
  senderName: 'NWS Denver CO',
};

const PLAIN: WeatherAlert = {
  id: 'plain1',
  event: 'Special Weather Statement',
  headline: '',
  severity: 'Unknown',
  urgency: 'Expected',
  expires: null,
  ends: null,
  areaDesc: 'Lakewood',
  description: 'Brief heavy snow showers will reduce visibility below a quarter mile at times through 6 PM.',
  instruction: null,
  senderName: 'NWS Denver CO',
};

describe('NWS alert parser', () => {
  it('splits labeled sections and normalizes wraps', () => {
    const sections = parseSections(SF[0].description);
    expect(sections.map((s) => s.label)).toEqual([
      'What', 'Where', 'When', 'Impacts', 'Additional details',
    ]);
    expect(sections[0].text).not.toContain('\n');
  });

  it('extracts only this event sentence from combined WHAT/WHEN', () => {
    const parsed = parseAlerts(SF, 'America/Los_Angeles');
    const warning = parsed.find((p) => p.event === 'Coastal Flood Warning')!;
    const what = warning.sections.find((s) => s.label === 'What')!;
    expect(what.text).toContain('2.5 feet of inundation');
    expect(what.text).not.toContain('sneaker waves');
    expect(what.text).not.toContain('Up to 2 ft');
    const when = warning.sections.find((s) => s.label === 'When')!;
    expect(when.text).toContain('Saturday');
    expect(when.text).not.toContain('noon PST Wednesday');
  });

  it('uses ends, not message expires, for the until time', () => {
    const parsed = parseAlerts(SF, 'America/Los_Angeles');
    const warning = parsed[0];
    expect(warning.event).toBe('Coastal Flood Warning'); // severe first
    expect(warning.until).toBe('2026-12-26T15:00:00-08:00');
    expect(warning.summaryLine).toContain('Severe');
    expect(warning.summaryLine).toContain('Sat');
    expect(warning.summaryLine).toContain('San Francisco');
  });

  it('marks shared sections/instruction so they render once', () => {
    const parsed = parseAlerts(SF, 'America/Los_Angeles');
    expect(parsed.every((p) => p.groupId)).toBe(true);
    expect(parsed.every((p) => p.instructionShared)).toBe(true);
    const impacts = parsed.map((p) => p.sections.find((s) => s.label === 'Impacts')!);
    expect(impacts.every((s) => s.shared)).toBe(true);
    const whats = parsed.map((p) => p.sections.find((s) => s.label === 'What')!);
    expect(whats.every((s) => !s.shared)).toBe(true);
  });

  it('shortens additional details but keeps full raw text', () => {
    const parsed = parseAlerts(SF, 'America/Los_Angeles');
    const details = parsed[0].sections.find((s) => s.label === 'Additional details')!;
    expect(details.truncated).toBe(true);
    expect(details.text.length).toBeLessThan(parsed[0].raw.description.length / 3);
    expect(parsed[0].raw.description).toContain('ADDITIONAL DETAILS');
    expect(parsed[0].instruction).toContain('NEVER turn your back on the ocean');
  });

  it('cuts total displayed characters by more than half vs raw dump', () => {
    const rawTotal = SF.reduce(
      (n, a) => n + a.headline.length + a.description.length + (a.instruction?.length ?? 0),
      0,
    );
    const compact = compactCharCount(parseAlerts(SF, 'America/Los_Angeles'));
    expect(compact).toBeLessThan(rawTotal / 2);
  });

  it('parses convective HAZARD/SOURCE/IMPACT and parameter facts', () => {
    const [p] = parseAlerts([TORNADO], 'America/Denver');
    expect(p.sections.map((s) => s.label)).toEqual(['Summary', 'Hazard', 'Source', 'Impact']);
    expect(p.facts).toContain('Tornado observed');
    expect(p.facts).toContain('Hail up to 1.75"');
    expect(p.area).toBe('Adams, Arapahoe, Denver');
    expect(p.instruction).toContain('TAKE COVER NOW');
  });

  it('handles sectionless statements and missing fields', () => {
    const [p] = parseAlerts([PLAIN]);
    expect(p.sections).toHaveLength(1);
    expect(p.whatLine).toContain('heavy snow showers');
    expect(p.summaryLine).toBe('Special Weather Statement · Lakewood');
  });

  it('extractForEvent keeps full text when no combined phrasing', () => {
    expect(extractForEvent('Flooding is possible.', 'Flood Watch')).toBe('Flooding is possible.');
  });
});
