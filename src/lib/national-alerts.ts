// National alert mapping: slim shape for the CONUS/UK radar overlay.
// Full description/instruction text is deliberately excluded (700+
// alerts would be megabytes); clicking a shape fetches the one full
// alert. Zone boundaries ship once in a deduped dictionary keyed by
// zone ref, not merged per alert, so shared zones cost bytes once.
import type { WeatherAlert } from './api';
import {
  parseZoneRefs,
  sanitizeAlertGeometry,
  simplifyAlertGeometry,
  type AlertGeometry,
} from './alert-geometry';

export interface NationalAlertsPayload {
  region: 'us' | 'uk';
  generatedAt: string;
  count: number;
  alerts: WeatherAlert[];
  /** Simplified zone boundaries by ref ("forecast/PAZ106"); US only. */
  zones: Record<string, AlertGeometry>;
}

interface NwsFeature {
  id?: string;
  geometry?: unknown;
  properties?: Record<string, string | null> & {
    parameters?: Record<string, string[]>;
    affectedZones?: string[];
  };
}

/** Map api.weather.gov/alerts/active GeoJSON to slim national alerts
 *  plus the unique zone refs the Worker must resolve server-side. */
export function mapNationalNwsAlerts(raw: unknown): {
  alerts: WeatherAlert[];
  zoneRefs: string[];
} {
  const features = (raw as { features?: unknown })?.features;
  if (!Array.isArray(features)) throw new Error('NWS active alerts: not a FeatureCollection');
  const alerts: WeatherAlert[] = [];
  const zoneRefs = new Set<string>();
  for (const f of features as NwsFeature[]) {
    const p = f?.properties;
    if (!f?.id || !p?.event) continue;
    const geometry = sanitizeAlertGeometry(f.geometry);
    const refs = geometry ? [] : parseZoneRefs(p.affectedZones);
    refs.forEach((r) => zoneRefs.add(r));
    alerts.push({
      id: f.id,
      event: p.event,
      headline: p.headline ?? '',
      severity: p.severity ?? 'Unknown',
      urgency: p.urgency ?? '',
      certainty: p.certainty ?? '',
      expires: p.expires ?? null,
      ends: p.ends ?? null,
      onset: p.onset ?? p.effective ?? null,
      areaDesc: (p.areaDesc ?? '').slice(0, 400),
      parameters: {},
      description: '',
      instruction: null,
      senderName: p.senderName ?? 'National Weather Service',
      // Warning polygons simplified for national zoom.
      geometry: geometry ? simplifyAlertGeometry(geometry, 0.01, 200) : null,
      zoneRefs: refs,
    });
  }
  return { alerts, zoneRefs: [...zoneRefs] };
}

/** Severity order for legend/filter chips, most severe first. */
export const SEVERITY_ORDER = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];

export function normalizeSeverity(severity: string): string {
  return SEVERITY_ORDER.includes(severity) ? severity : 'Unknown';
}
