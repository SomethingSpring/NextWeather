// Alert map shapes: NWS GeoJSON geometry and Met Office NSWWS polygons,
// sanitized and size-capped before they reach the radar map (or the
// localStorage cache). Zone/area alerts carry no polygon in the alert
// product itself, but NWS publishes each affected zone's real boundary;
// those merged zone shapes render dashed so they read as area alerts,
// never as precise warning polygons.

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
  // Some NWS zones (coastal MD/DE) publish GeometryCollection of
  // Polygon + MultiPolygon; merge the polygonal members.
  if (g.type === 'GeometryCollection') {
    const members = (g as { geometries?: unknown }).geometries;
    if (!Array.isArray(members)) return null;
    const polys: number[][][][] = [];
    for (const member of members) {
      const clean = sanitizeAlertGeometry(member);
      if (!clean) continue;
      if (clean.type === 'Polygon') polys.push(clean.coordinates);
      else polys.push(...clean.coordinates);
    }
    return polys.length > 0
      ? capPoints({ type: 'MultiPolygon', coordinates: polys })
      : null;
  }
  return null;
}

/** Douglas-Peucker simplification for national-zoom shapes: zone
 *  boundaries carry far more detail than a CONUS view can show, and
 *  700+ alerts must stay a light payload. Tolerance is in degrees
 *  (~0.03 = 3 km); coordinates round to 3dp and a point cap backstops. */
function simplifyRing(ring: number[][], tolerance: number): number[][] {
  if (ring.length <= 5) return ring;
  const open = ring.slice(0, -1);
  const keep = new Array<boolean>(open.length).fill(false);
  keep[0] = true;
  keep[open.length - 1] = true;
  const stack: Array<[number, number]> = [[0, open.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const [ax, ay] = open[a];
    const [bx, by] = open[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1e-12;
    let worst = -1;
    let worstDist = tolerance;
    for (let i = a + 1; i < b; i++) {
      const dist = Math.abs(dy * open[i][0] - dx * open[i][1] + bx * ay - by * ax) / len;
      if (dist > worstDist) {
        worstDist = dist;
        worst = i;
      }
    }
    if (worst >= 0) {
      keep[worst] = true;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out = open.filter((_, i) => keep[i]);
  if (out.length < 3) return ring;
  out.push([...out[0]]);
  return out;
}

export function simplifyAlertGeometry(
  geometry: AlertGeometry,
  tolerance = 0.03,
  maxPoints = 160,
): AlertGeometry {
  const round3 = (ring: number[][]) => {
    const pts: number[][] = [];
    for (const [lon, lat] of ring) {
      const pt = [Math.round(lon * 1000) / 1000, Math.round(lat * 1000) / 1000];
      const prev = pts[pts.length - 1];
      if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) pts.push(pt);
    }
    if (pts.length >= 3) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) pts.push([...first]);
    }
    return pts;
  };
  const simpPoly = (poly: number[][][]) =>
    poly.map((ring) => round3(simplifyRing(ring, tolerance))).filter((r) => r.length >= 4);
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const simplified = polys.map(simpPoly).filter((p) => p.length > 0);
  if (simplified.length === 0) return geometry;
  const result: AlertGeometry =
    simplified.length === 1
      ? { type: 'Polygon', coordinates: simplified[0] }
      : { type: 'MultiPolygon', coordinates: simplified };
  // Point-cap backstop via the same decimation as sanitize.
  const total = countPoints(result);
  if (total <= maxPoints) return result;
  const ratio = maxPoints / total;
  const capRing = (ring: number[][]) =>
    decimateRing(ring, Math.max(4, Math.floor(ring.length * ratio)));
  return result.type === 'Polygon'
    ? { type: 'Polygon', coordinates: result.coordinates.map(capRing) }
    : { type: 'MultiPolygon', coordinates: result.coordinates.map((p) => p.map(capRing)) };
}

/** NWS zone reference, e.g. "forecast/PAZ106" or "county/PAC029".
 *  Types are the api.weather.gov zone collections; ids are UGC codes. */
export const ZONE_REF_RE = /^(forecast|county|fire|marine)\/([A-Z]{2}[A-Z0-9]{4})$/;

export function isZoneRef(value: string): boolean {
  return ZONE_REF_RE.test(value);
}

/** Extract validated zone refs from an alert's affectedZones URLs.
 *  Only api.weather.gov zone URLs count; anything else is dropped, so
 *  upstream payloads can never point the zone proxy at another host. */
export function parseZoneRefs(affectedZones: unknown): string[] {
  if (!Array.isArray(affectedZones)) return [];
  const refs: string[] = [];
  for (const raw of affectedZones) {
    if (typeof raw !== 'string') continue;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.hostname !== 'api.weather.gov') continue;
    const match = url.pathname.match(/^\/zones\/([a-z]+)\/([A-Z0-9]+)$/);
    if (!match) continue;
    const ref = `${match[1]}/${match[2]}`;
    if (isZoneRef(ref) && !refs.includes(ref)) refs.push(ref);
  }
  return refs;
}

/** Merge zone boundary geometries into one MultiPolygon per alert,
 *  capped like warning polygons so a 40-zone watch stays light. */
export function mergeZoneGeometries(
  geometries: Array<AlertGeometry | null | undefined>,
): AlertGeometry | null {
  const polys: number[][][][] = [];
  for (const g of geometries) {
    if (!g) continue;
    if (g.type === 'Polygon') polys.push(g.coordinates);
    else polys.push(...g.coordinates);
  }
  if (polys.length === 0) return null;
  return capPoints({ type: 'MultiPolygon', coordinates: polys });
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
  /** Precise warning polygon from the alert product itself. */
  geometry?: AlertGeometry | null;
  /** Merged affected-zone boundaries for area alerts (dashed). */
  zoneGeometry?: AlertGeometry | null;
}

export interface AlertFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: AlertGeometry;
    properties: {
      id: string;
      event: string;
      severity: string;
      color: string;
      kind: 'polygon' | 'zone';
    };
  }>;
}

/** GeoJSON for the radar alert layers: warning polygons first-class,
 *  area alerts via their merged zone boundaries (kind "zone"). */
export function alertsToFeatureCollection(alerts: AlertShapeSource[]): AlertFeatureCollection {
  const features: AlertFeatureCollection['features'] = [];
  for (const a of alerts) {
    const geometry = a.geometry ?? a.zoneGeometry;
    if (!geometry) continue;
    features.push({
      type: 'Feature',
      geometry,
      properties: {
        id: a.id,
        event: a.event,
        severity: a.severity,
        color: severityColor(a.severity),
        kind: a.geometry ? 'polygon' : 'zone',
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

/** Severities present among shaped alerts, most severe first (legend). */
export function shapedSeverities(alerts: AlertShapeSource[]): string[] {
  const order = ['Extreme', 'Severe', 'Moderate', 'Minor', 'Unknown'];
  const present = new Set(
    alerts
      .filter((a) => a.geometry || a.zoneGeometry)
      .map((a) => (a.severity in SEVERITY_COLORS ? a.severity : 'Unknown')),
  );
  return order.filter((s) => present.has(s));
}
