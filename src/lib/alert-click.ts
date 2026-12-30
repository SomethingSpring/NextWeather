// Resolving a radar-map click to alert candidates. Kept pure so the
// overlap/dedupe/ordering rules are unit-tested: a click must never
// silently do nothing when it lands on (or near) an alert shape.
import type { WeatherAlert } from './api';
import { normalizeSeverity, SEVERITY_ORDER } from './national-alerts';

/** Every layer that can carry an alert shape, fills and outlines. */
export const ALERT_LAYER_IDS = ['alert-fill', 'alert-outline', 'zone-fill', 'zone-outline'];

export interface ClickedFeatureLike {
  properties?: Record<string, unknown> | null;
}

/**
 * Map rendered features at a click point to distinct alerts, most
 * severe first; precise warning polygons rank above broad zone shapes
 * at equal severity. Unknown ids are dropped, never thrown on.
 */
export function resolveAlertCandidates(
  features: ClickedFeatureLike[] | undefined,
  alertsById: ReadonlyMap<string, WeatherAlert>,
): WeatherAlert[] {
  const kindById = new Map<string, string>();
  for (const f of features ?? []) {
    const id = f.properties?.id;
    if (typeof id !== 'string' || !alertsById.has(id)) continue;
    const kind = typeof f.properties?.kind === 'string' ? f.properties.kind : 'zone';
    // A polygon hit for the same alert outranks a zone hit.
    if (kindById.get(id) !== 'polygon') kindById.set(id, kind);
  }
  return [...kindById.entries()]
    .map(([id, kind]) => ({ alert: alertsById.get(id)!, kind }))
    .sort((a, b) => {
      const sev =
        SEVERITY_ORDER.indexOf(normalizeSeverity(a.alert.severity)) -
        SEVERITY_ORDER.indexOf(normalizeSeverity(b.alert.severity));
      if (sev !== 0) return sev;
      if (a.kind !== b.kind) return a.kind === 'polygon' ? -1 : 1;
      return a.alert.event.localeCompare(b.alert.event);
    })
    .map((x) => x.alert);
}
