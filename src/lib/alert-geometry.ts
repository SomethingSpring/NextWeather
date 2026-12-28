// Alert map shapes: NWS GeoJSON geometry and Met Office NSWWS polygons,
// sanitized and size-capped before they reach the radar map (or the
// localStorage cache). Zone/area alerts have no geometry upstream; they
// stay geometry-less here rather than getting an invented shape.

export type AlertGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] };

/** Hard cap on total ring points kept per alert. NSWWS warning polygons
 *  can carry tens of thousands of points; the map (and cache) only needs
 *  a faithful outline, so oversized rings are decimated evenly. */
export const MAX_GEOMETRY_POINTS = 2000;

const round5 = (v: number) => Math.round(v * 100000) / 100000;

function sanitizeRing(raw: unknown): number[][] | null {
  if (!Array.isArray(raw)) return null;
  const pts: number[][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const lon = Number(p[0]);
    const lat = Number(p[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (lon < -180 || lon > 180 || lat < -90 || lat > 90) continue;
    const pt = [round5(lon), round5(lat)];
    const prev = pts[pts.length - 1];
    if (prev && prev[0] === pt[0] && prev[1] === pt[1]) continue;
    pts.push(pt);
  }
  if (pts.length < 3) return null;
  // Close the ring if upstream left it open.
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) pts.push([...first]);
  return pts.length >= 4 ? pts : null;
}

function sanitizePolygon(raw: unknown): number[][][] | null {
  if (!Array.isArray(raw)) return null;
  const rings = raw.map(sanitizeRing).filter((r): r is number[][] => r !== null);
  // First ring is the outer boundary; without it there is no shape.
  return rings.length > 0 && sanitizeRing(raw[0]) !== null ? rings : null;
}

function countPoints(geometry: AlertGeometry): number {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polys.reduce((sum, poly) => sum + poly.reduce((s, ring) => s + ring.length, 0), 0);
}

/** Evenly decimate a ring to at most `max` points, keeping closure. */
function decimateRing(ring: number[][], max: number): number[][] {
  if (ring.length <= max) return ring;
  const open = ring.slice(0, -1); // drop closing duplicate
  const keep = Math.max(3, max - 1);
  const out: number[][] = [];
  for (let i = 0; i < keep; i++) {
    out.push(open[Math.floor((i * open.length) / keep)]);
  }
  out.push([...out[0]]);
  return out;
}

function capPoints(geometry: AlertGeometry): AlertGeometry {
  const total = countPoints(geometry);
  if (total <= MAX_GEOMETRY_POINTS) return geometry;
  const ratio = MAX_GEOMETRY_POINTS / total;
  const capRing = (ring: number[][]) =>
    decimateRing(ring, Math.max(4, Math.floor(ring.length * ratio)));
  if (geometry.type === 'Polygon') {
    return { type: 'Polygon', coordinates: geometry.coordinates.map(capRing) };
  }
  return {
    type: 'MultiPolygon',
    coordinates: geometry.coordinates.map((poly) => poly.map(capRing)),
  };
}

/** Validate + cap an upstream geometry value; null when absent/invalid
 *  (zone alerts, RSS warnings, malformed payloads). */
export function sanitizeAlertGeometry(raw: unknown): AlertGeometry | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as { type?: unknown; coordinates?: unknown };
  if (g.type === 'Polygon') {
    const coordinates = sanitizePolygon(g.coordinates);
    return coordinates ? capPoints({ type: 'Polygon', coordinates }) : null;
  }
  if (g.type === 'MultiPolygon') {
    if (!Array.isArray(g.coordinates)) return null;
    const coordinates = g.coordinates
      .map(sanitizePolygon)
      .filter((p): p is number[][][] => p !== null);
    return coordinates.length > 0 ? capPoints({ type: 'MultiPolygon', coordinates }) : null;
  }
  return null;
}

/** Severity colors, matching the .alert.sev-* border colors in index.css. */
export const SEVERITY_COLORS: Record<string, string> = {
  Extreme: '#ef4444',
  Severe: '#f97316',
  Moderate: '#facc15',
  Minor: '#38bdf8',
  Unknown: '#94a3b8',
};

export function severityColor(severity: string): string {
  return SEVERITY_COLORS[severity] ?? SEVERITY_COLORS.Unknown;
}

export interface AlertShapeSource {
  id: string;
  event: string;
  severity: string;
  geometry?: AlertGeometry | null;
}

export interface AlertFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: AlertGeometry;
    properties: { id: string; event: string; severity: string; color: string };
  }>;
}

/** GeoJSON for the radar alert layers: only alerts with a real shape. */
export function alertsToFeatureCollection(alerts: AlertShapeSource[]): AlertFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: alerts
      .filter((a) => a.geometry)
      .map((a) => ({
        type: 'Feature' as const,
        geometry: a.geometry as AlertGeometry,
        properties: {
          id: a.id,
          event: a.event,
          severity: a.severity,
          color: severityColor(a.severity),
        },
      })),
  };
}

/** Severities present among shaped alerts, most severe first (legend). */
export function shapedSeverities(alerts: AlertShapeSource[]): string[] {
  const order = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];
  const present = new Set(
    alerts.filter((a) => a.geometry).map((a) => (a.severity in SEVERITY_COLORS ? a.severity : 'Unknown')),
  );
  return order.filter((s) => present.has(s));
}
