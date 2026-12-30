import { describe, expect, it } from 'vitest';
import { ALERT_LAYER_IDS, resolveAlertCandidates } from './alert-click';
import type { WeatherAlert } from './api';

const alert = (id: string, event: string, severity: string): WeatherAlert => ({
  id,
  event,
  headline: '',
  severity,
  urgency: '',
  certainty: '',
  expires: null,
  ends: null,
  onset: null,
  areaDesc: '',
  parameters: {},
  description: '',
  instruction: null,
  senderName: 'NWS',
  geometry: null,
});
const byId = new Map([
  ['zone1', alert('zone1', 'Flood Watch', 'Severe')],
  ['zone2', alert('zone2', 'Wind Advisory', 'Moderate')],
  ['poly1', alert('poly1', 'Flood Warning', 'Severe')],
  ['extreme', alert('extreme', 'Tornado Warning', 'Extreme')],
]);
const feat = (id: unknown, kind = 'zone') => ({ properties: { id, kind } });

describe('resolveAlertCandidates', () => {
  it('includes zone layers in interactive ids', () => {
    expect(ALERT_LAYER_IDS).toContain('zone-fill');
    expect(ALERT_LAYER_IDS).toContain('zone-outline');
  });
  it('resolves a zone-only click', () => {
    expect(resolveAlertCandidates([feat('zone1')], byId).map((a) => a.id)).toEqual(['zone1']);
  });
  it('dedupes fill+outline hits for the same alert', () => {
    const got = resolveAlertCandidates([feat('zone1'), feat('zone1')], byId);
    expect(got).toHaveLength(1);
  });
  it('orders overlaps by severity, polygon above zone at equal severity', () => {
    const got = resolveAlertCandidates(
      [feat('zone2'), feat('zone1'), feat('poly1', 'polygon'), feat('extreme', 'polygon')],
      byId,
    );
    expect(got.map((a) => a.id)).toEqual(['extreme', 'poly1', 'zone1', 'zone2']);
  });
  it('drops unknown/junk ids instead of no-oping on valid ones', () => {
    const got = resolveAlertCandidates([feat('nope'), feat(42), {}, feat('zone2')], byId);
    expect(got.map((a) => a.id)).toEqual(['zone2']);
  });
  it('empty features resolve empty', () => {
    expect(resolveAlertCandidates(undefined, byId)).toEqual([]);
    expect(resolveAlertCandidates([], byId)).toEqual([]);
  });
});
