// 3D radar: react-map-gl (MapLibre entry point) + free basemap + free
// DEM terrain + HD radar tiles (LibreWXR, RainViewer fallback) draped
// over the terrain.
// Lazy-loaded from App so MapLibre stays out of the initial bundle.
//
// Basemap: OpenFreeMap "liberty" vector style in light theme; Esri dark
// gray raster in dark theme (OpenFreeMap has no dark style). Terrain:
// Mapterhorn terrarium DEM tiles (free), toggled with MapLibre's
// TerrainControl via react-map-gl. All keyless.
import { useEffect, useMemo, useRef, useState } from 'react';
import Map, {
  AttributionControl,
  Layer,
  Marker,
  NavigationControl,
  Source,
  TerrainControl,
  type MapRef,
} from 'react-map-gl/maplibre';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);
// All radar frames preload as hidden layers; allow more parallel tile
// requests so the full loop is cached before playback reaches it.
maplibregl.setMaxParallelImageRequests(32);
import {
  fetchNationalAlerts,
  fetchNwsAlertById,
  prefetchNwsAlert,
  fetchRadarFrames,
  fetchZoneGeometries,
  type AlertGeometry,
  type NationalAlertsPayload,
  type Place,
  type RadarFrames,
  type WeatherAlert,
} from '../lib/api';
import { isUkCoords } from '../lib/uk-alerts';
import { normalizeSeverity, SEVERITY_ORDER } from '../lib/national-alerts';
import {
  alertsToFeatureCollection,
  mergeZoneGeometries,
  severityColor,
  shapedSeverities,
} from '../lib/alert-geometry';
import { Button } from '@/components/ui/button';
import { ALERT_LAYER_IDS, resolveAlertCandidates } from '../lib/alert-click';

interface Props {
  place: Place;
  theme: 'dark' | 'light';
  timezone?: string;
  full?: boolean;
  /** Active alerts for the place; those with a polygon render as a
   *  severity-colored overlay above the radar, below map labels. */
  alerts?: WeatherAlert[] | null;
  selectedAlertId?: string | null;
  onAlertSelect?: (alert: WeatherAlert) => void;
  /** National-view shape click. Called immediately with the slim
   *  alert (state 'loading') so the sheet opens at once, again with
   *  the full alert ('ready'), or slim + 'error' if the fetch fails:
   *  a shape click is never a silent no-op. */
  onNationalAlertSelect?: (
    alert: WeatherAlert,
    source: 'nws' | 'metoffice',
    state?: 'loading' | 'ready' | 'error',
  ) => void;
}

const NATIONAL_BOUNDS: Record<'us' | 'uk', [[number, number], [number, number]]> = {
  us: [
    [-124.8, 24.4],
    [-66.9, 49.4],
  ],
  uk: [
    [-8.7, 49.8],
    [1.9, 60.9],
  ],
};

const DEM_TILES = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
const TERRAIN = { source: 'dem', exaggeration: 1.3 };
const ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://openfreemap.org/">OpenFreeMap</a> · Terrain <a href="https://mapterhorn.com/attribution">Mapterhorn</a> · Radar <a href="https://librewxr.net/">LibreWXR</a> (CC BY 4.0)';

// Module-level constant, NOT a function returning a fresh object:
// react-map-gl identity-checks the mapStyle prop
// (nextProps.mapStyle !== currProps.mapStyle) and calls
// map.setStyle() on any identity change. A fresh style object per
// render meant setStyle ran on every playback frame tick, tearing
// down and re-adding the radar/DEM sources and refetching tiles,
// which flashed blank between frames in dark theme.
const DARK_STYLE: maplibregl.StyleSpecification = {
    version: 8,
    sources: {
      'esri-dark-base': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution: 'Tiles © <a href="https://www.esri.com/">Esri</a>',
      },
      'esri-dark-ref': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
      },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#0b1220' } },
      { id: 'esri-dark-base', type: 'raster', source: 'esri-dark-base' },
      { id: 'esri-dark-ref', type: 'raster', source: 'esri-dark-ref' },
  ],
};

export default function Radar({
  place,
  theme,
  timezone,
  full,
  alerts,
  selectedAlertId,
  onAlertSelect,
  onNationalAlertSelect,
}: Props) {
  const mapRef = useRef<MapRef>(null);
  const [frames, setFrames] = useState<RadarFrames | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  // Terrain view on by default; TerrainControl toggles it on the map and
  // onTerrain syncs this state so the controlled `terrain` prop (and
  // theme switches, which reload the style) preserve the user's choice.
  const [is3d, setIs3d] = useState(true);
  const is3dRef = useRef(true);
  const [beforeId, setBeforeId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const framesRef = useRef<RadarFrames | null>(null);
  // Alert overlay: on by default when shaped alerts exist. The GeoJSON
  // is memoized on the alerts array identity so playback frame ticks
  // never rebuild it (fresh-object churn is what caused radar flashing).
  const [showAlerts, setShowAlerts] = useState(true);
  // National scope (full Radar view only): every active alert in the
  // country, lazy-loaded on first switch, refreshed every 5 minutes
  // while shown. Local camera is saved and restored on switch back.
  const nationalRegion: 'us' | 'uk' = isUkCoords(place.lat, place.lon) ? 'uk' : 'us';
  const [scope, setScope] = useState<'local' | 'national'>('local');
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [national, setNational] = useState<NationalAlertsPayload | null>(null);
  const [nationalLoading, setNationalLoading] = useState(false);
  const [nationalError, setNationalError] = useState<string | null>(null);
  const [severityFilter, setSeverityFilter] = useState<Set<string> | null>(null);
  const localCamera = useRef<{ center: [number, number]; zoom: number; pitch: number } | null>(
    null,
  );
  useEffect(() => {
    if (scope !== 'national') return;
    let cancelled = false;
    const load = async () => {
      setNationalLoading(true);
      try {
        const data = await fetchNationalAlerts(nationalRegion);
        if (cancelled) return;
        setNational(data);
        setNationalError(null);
      } catch {
        if (!cancelled) setNationalError('National alerts unavailable right now.');
      } finally {
        if (!cancelled) setNationalLoading(false);
      }
    };
    load();
    const id = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [scope, nationalRegion]);
  const switchScope = (next: 'local' | 'national') => {
    if (next === scope) return;
    const map = mapRef.current;
    if (map && next === 'national') {
      const center = map.getCenter();
      localCamera.current = {
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        pitch: map.getPitch(),
      };
      map.fitBounds(NATIONAL_BOUNDS[nationalRegion], {
        padding: 24,
        pitch: 0,
        bearing: 0,
        duration: 900,
      });
    } else if (map && localCamera.current) {
      map.flyTo({ ...localCamera.current, duration: 900 });
    } else if (map) {
      map.flyTo({ center: [place.lon, place.lat], zoom: 8, pitch: is3d ? 50 : 0, duration: 900 });
    }
    setScope(next);
  };
  const [hoveringAlert, setHoveringAlert] = useState(false);
  // Overlapping shapes at one click point: picker list instead of
  // guessing (or worse, doing nothing).
  const [picker, setPicker] = useState<WeatherAlert[] | null>(null);
  // Area alerts (no warning polygon) resolve their affected-zone
  // boundaries lazily, only because the radar is on screen. Fetches
  // are deduped/session-cached in fetchZoneGeometries; failures leave
  // the alert shapeless rather than inventing a shape.
  const [zoneShapes, setZoneShapes] = useState<Record<string, AlertGeometry | null>>({});
  const [zonesLoading, setZonesLoading] = useState(false);
  useEffect(() => {
    const area = (alerts ?? []).filter((a) => !a.geometry && (a.zoneRefs?.length ?? 0) > 0);
    if (area.length === 0) return;
    let cancelled = false;
    setZonesLoading(true);
    fetchZoneGeometries(area.flatMap((a) => a.zoneRefs ?? []))
      .then((byRef) => {
        if (cancelled) return;
        setZoneShapes((prev) => {
          const next = { ...prev };
          for (const a of area) {
            next[a.id] = mergeZoneGeometries((a.zoneRefs ?? []).map((ref) => byRef.get(ref)));
          }
          return next;
        });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setZonesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [alerts]);
  const alertsWithShapes = useMemo(
    () =>
      (alerts ?? []).map((a) =>
        a.geometry ? a : { ...a, zoneGeometry: zoneShapes[a.id] ?? null },
      ),
    [alerts, zoneShapes],
  );
  const nationalWithShapes = useMemo(
    () =>
      (national?.alerts ?? []).map((a) =>
        a.geometry
          ? a
          : {
              ...a,
              zoneGeometry: mergeZoneGeometries(
                (a.zoneRefs ?? []).map((ref) => national?.zones[ref]),
              ),
            },
      ),
    [national],
  );
  const activeAlerts = useMemo(() => {
    if (scope !== 'national') return alertsWithShapes;
    if (!severityFilter) return nationalWithShapes;
    return nationalWithShapes.filter((a) =>
      severityFilter.has(normalizeSeverity(a.severity)),
    );
  }, [scope, alertsWithShapes, nationalWithShapes, severityFilter]);
  const alertFeatures = useMemo(
    () => alertsToFeatureCollection(activeAlerts),
    [activeAlerts],
  );
  const shapedCount = alertFeatures.features.length;
  const zoneShapedCount = alertFeatures.features.filter(
    (f) => f.properties.kind === 'zone',
  ).length;
  const totalAlertCount =
    scope === 'national' ? activeAlerts.length : (alerts?.length ?? 0);
  const shapelessCount = totalAlertCount - shapedCount;
  const legendSeverities = useMemo(
    () =>
      scope === 'national'
        ? SEVERITY_ORDER.filter((sev) =>
            nationalWithShapes.some(
              (a) =>
                (a.geometry || a.zoneGeometry) && normalizeSeverity(a.severity) === sev,
            ),
          )
        : shapedSeverities(alertsWithShapes),
    [scope, nationalWithShapes, alertsWithShapes],
  );
  const alertsVisible = showAlerts && shapedCount > 0;

  // Insert overlays below labels: first symbol layer (liberty) or the
  // Esri reference raster (dark style). Recomputed as styles load.
  const syncBeforeId = () => {
    const map = mapRef.current?.getMap();
    if (!map?.isStyleLoaded()) return;
    const layers = map.getStyle().layers ?? [];
    const next =
      layers.find((l) => l.type === 'symbol')?.id ??
      (map.getLayer('esri-dark-ref') ? 'esri-dark-ref' : undefined);
    setBeforeId((prev) => (prev === next ? prev : next));
  };

  // Recenter on location change (initialViewState covers first mount).
  const firstPlace = useRef(true);
  useEffect(() => {
    if (firstPlace.current) {
      firstPlace.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map || scopeRef.current === 'national') return;
    map.flyTo({
      center: [place.lon, place.lat],
      zoom: Math.max(map.getZoom(), 8),
      duration: 900,
    });
  }, [place]);

  // Load radar frames (LibreWXR HD + nowcast, RainViewer fallback);
  // refresh every 10 minutes. Default to the latest observed frame.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchRadarFrames();
        if (cancelled) return;
        if (data.frames.length === 0) throw new Error('No radar frames available');
        framesRef.current = data;
        setFrames(data);
        setFrameIdx(data.latestPastIdx);
        setError(null);
      } catch {
        if (!cancelled) setError('Radar unavailable right now. The forecast is unaffected.');
      }
    };
    load();
    const id = window.setInterval(load, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Playback. Hold the current frame until the next frame's tiles are
  // loaded instead of advancing into a blank/flashing frame.
  useEffect(() => {
    if (!playing || !frames) return;
    const id = window.setInterval(() => {
      setFrameIdx((i) => {
        const next = (i + 1) % frames.frames.length;
        const map = mapRef.current?.getMap();
        if (map && map.getSource(`radar-${next}`) && !map.isSourceLoaded(`radar-${next}`)) {
          return i;
        }
        return next;
      });
    }, 700);
    return () => window.clearInterval(id);
  }, [playing, frames]);

  const frame =
    frames && frames.frames.length > 0
      ? frames.frames[Math.min(frameIdx, frames.frames.length - 1)]
      : null;
  // Every frame stays mounted as its own Source/Layer (see render):
  // swapping one source's tiles per frame forced a full tile refetch
  // and a blank flash between frames. Mounted hidden layers preload
  // their tiles, and playback only crossfades raster-opacity.
  const radarTileUrl = (path: string) =>
    frames
      ? `${frames.host}${path}/${frames.tileSize}/{z}/{x}/{y}/${frames.colorScheme}/1_1.png`
      : '';
  const frameClock = frame
    ? new Date(frame.time * 1000).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        ...(timezone ? { timeZone: timezone } : {}),
      })
    : '--';
  const latestPastTime = frames?.frames[frames.latestPastIdx]?.time;
  const frameLabel =
    frame && latestPastTime
      ? frame.kind === 'nowcast'
        ? `Forecast +${Math.round((frame.time - latestPastTime) / 60)}m · ${frameClock}`
        : frame.time === latestPastTime
          ? `Now · ${frameClock}`
          : frameClock
      : frameClock;

  const openAlert = (alert: WeatherAlert) => {
    setPicker(null);
    if (scope !== 'national') {
      onAlertSelect?.(alert);
      return;
    }
    if (nationalRegion === 'uk') {
      onNationalAlertSelect?.(alert, 'metoffice', 'ready');
      return;
    }
    // Open immediately with slim data; full text fills in.
    onNationalAlertSelect?.(alert, 'nws', 'loading');
    fetchNwsAlertById(alert.id)
      .then((fullAlert) =>
        fullAlert
          ? onNationalAlertSelect?.(fullAlert, 'nws', 'ready')
          : onNationalAlertSelect?.(alert, 'nws', 'error'),
      )
      .catch(() => onNationalAlertSelect?.(alert, 'nws', 'error'));
  };
  // Query with a small pixel tolerance: a single-pixel query misses
  // thin zone shapes and is offset under 3D terrain, which made zone
  // clicks silently do nothing. All alert layers, fills + outlines.
  const candidatesAt = (point: { x: number; y: number }): WeatherAlert[] => {
    const map = mapRef.current?.getMap();
    if (!map || !alertsVisible) return [];
    const layers = ALERT_LAYER_IDS.filter((id) => map.getLayer(id));
    if (layers.length === 0) return [];
    const tol = 6;
    const features = map.queryRenderedFeatures(
      [
        [point.x - tol, point.y - tol],
        [point.x + tol, point.y + tol],
      ],
      { layers },
    );
    return resolveAlertCandidates(
      features,
      new globalThis.Map(activeAlerts.map((a) => [a.id, a] as const)),
    );
  };

  return (
    <div>
      {full && (
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[12.5px]">
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Radar scope">
            <Button
              size="sm"
              variant={scope === 'local' ? 'secondary' : 'ghost'}
              onClick={() => switchScope('local')}
              aria-pressed={scope === 'local'}
            >
              Local
            </Button>
            <Button
              size="sm"
              variant={scope === 'national' ? 'secondary' : 'ghost'}
              onClick={() => switchScope('national')}
              aria-pressed={scope === 'national'}
            >
              {nationalRegion === 'uk' ? 'UK National' : 'US National'}
            </Button>
          </div>
          {scope === 'national' && (
            <span style={{ color: 'var(--muted-foreground)' }}>
              {nationalLoading && !national
                ? 'Loading national alerts...'
                : nationalError && !national
                  ? nationalError
                  : national
                    ? `${national.count} active alerts nationwide`
                    : ''}
            </span>
          )}
        </div>
      )}
      <div
        className={`radar-map ${full ? 'full' : ''}`}
        role="img"
        aria-label={scope === 'national' ? `${nationalRegion === 'uk' ? 'UK' : 'US'} national weather radar with all active alerts` : `3D weather radar map centered on ${place.name}`}
      >
        <Map
          ref={mapRef}
          initialViewState={{
            longitude: place.lon,
            latitude: place.lat,
            zoom: 8,
            pitch: 50,
          }}
          maxPitch={70}
          mapStyle={
            theme === 'light' ? 'https://tiles.openfreemap.org/styles/liberty' : DARK_STYLE
          }
          // Controlled terrain: null removes it (react-map-gl applies
          // the prop on style/source load, so it survives theme swaps).
          terrain={is3d ? TERRAIN : (null as unknown as undefined)}
          attributionControl={false}
          interactiveLayerIds={alertsVisible ? ALERT_LAYER_IDS : []}
          cursor={hoveringAlert ? 'pointer' : undefined}
          onClick={(e) => {
            const candidates = candidatesAt(e.point);
            if (candidates.length === 1) openAlert(candidates[0]);
            else if (candidates.length > 1) {
              setPicker(candidates);
              // Warm full original text for every candidate so the
              // detail sheet opens complete, whichever is picked.
              if (scope === 'national' && nationalRegion === 'us') {
                candidates.forEach((c) => prefetchNwsAlert(c.id));
              }
            }
            else setPicker(null);
          }}
          onMouseMove={(e) => setHoveringAlert(candidatesAt(e.point).length > 0)}
          onMouseLeave={() => setHoveringAlert(false)}
          onLoad={(e) => {
            syncBeforeId();
            // react-map-gl has no onTerrain callback; TerrainControl
            // toggles terrain on the map directly, so sync state (and
            // pitch) from the map's own terrain event.
            e.target.on('terrain', () => {
              const next = !!e.target.getTerrain();
              if (next === is3dRef.current) return;
              is3dRef.current = next;
              setIs3d(next);
              e.target.easeTo(
                next ? { pitch: 50, duration: 700 } : { pitch: 0, bearing: 0, duration: 700 },
              );
            });
          }}
          onStyleData={syncBeforeId}
          onError={(e) => {
            // LibreWXR tile failure: fall back to RainViewer once.
            const err = e as unknown as { sourceId?: string };
            if (err.sourceId?.startsWith('radar') && framesRef.current?.source === 'librewxr') {
              framesRef.current = null;
              fetchRadarFrames(undefined, true)
                .then((data) => {
                  if (data.frames.length === 0) return;
                  framesRef.current = data;
                  setFrames(data);
                  setFrameIdx(data.latestPastIdx);
                })
                .catch(() => setError('Radar unavailable right now. The forecast is unaffected.'));
            }
          }}
          style={{ width: '100%', height: '100%' }}
        >
          <NavigationControl position="top-right" visualizePitch />
          <TerrainControl position="top-right" source="dem" exaggeration={1.3} />
          <AttributionControl compact={false} customAttribution={ATTRIBUTION} />
          <Source
            id="dem"
            type="raster-dem"
            tiles={[DEM_TILES]}
            encoding="terrarium"
            tileSize={512}
            maxzoom={15}
            attribution='© <a href="https://mapterhorn.com/attribution">Mapterhorn</a>'
          >
            <Layer
              id="hillshade"
              type="hillshade"
              beforeId={beforeId}
              paint={{ 'hillshade-exaggeration': 0.5 }}
            />
          </Source>
          {frames?.frames.map((f, i) => (
            <Source
              key={`${frames.source}-${f.path}`}
              id={`radar-${i}`}
              type="raster"
              tiles={[radarTileUrl(f.path)]}
              tileSize={frames.tileSize}
              maxzoom={frames.maxZoom}
              attribution={
                i === 0
                  ? frames.source === 'rainviewer'
                    ? 'Weather data by <a href="https://www.rainviewer.com/">RainViewer</a>'
                    : 'Radar by <a href="https://librewxr.net/">LibreWXR</a> (CC BY 4.0)'
                  : undefined
              }
            >
              <Layer
                id={`radar-${i}`}
                type="raster"
                beforeId={beforeId}
                paint={{
                  // Instant swap between preloaded frames, no
                  // crossfade: crossfading 0.65 -> 0.65 dips total
                  // opacity mid-transition (both layers ~0.33),
                  // which reads as a flash over the dark basemap.
                  'raster-opacity': i === frameIdx ? 0.65 : 0,
                  'raster-opacity-transition': { duration: 0, delay: 0 },
                  'raster-fade-duration': 0,
                }}
              />
            </Source>
          ))}
          {alertsVisible && (
            <Source id="alert-polygons" type="geojson" data={alertFeatures}>
              {/* Area-alert zone boundaries first (under warning
                  polygons): lighter fill + dashed outline so they
                  read as broad areas, not precise polygons. */}
              <Layer
                id="zone-fill"
                type="fill"
                beforeId={beforeId}
                filter={['==', ['get', 'kind'], 'zone']}
                paint={{
                  'fill-color': ['get', 'color'],
                  'fill-opacity': [
                    'case',
                    ['==', ['get', 'id'], selectedAlertId ?? ''],
                    0.2,
                    0.08,
                  ],
                }}
              />
              <Layer
                id="zone-outline"
                type="line"
                beforeId={beforeId}
                filter={['==', ['get', 'kind'], 'zone']}
                paint={{
                  'line-color': ['get', 'color'],
                  'line-width': [
                    'case',
                    ['==', ['get', 'id'], selectedAlertId ?? ''],
                    2.6,
                    1.4,
                  ],
                  'line-opacity': 0.9,
                  'line-dasharray': [2, 2],
                }}
              />
              <Layer
                id="alert-fill"
                type="fill"
                beforeId={beforeId}
                filter={['==', ['get', 'kind'], 'polygon']}
                paint={{
                  'fill-color': ['get', 'color'],
                  'fill-opacity': [
                    'case',
                    ['==', ['get', 'id'], selectedAlertId ?? ''],
                    0.34,
                    0.18,
                  ],
                }}
              />
              <Layer
                id="alert-outline"
                type="line"
                beforeId={beforeId}
                filter={['==', ['get', 'kind'], 'polygon']}
                paint={{
                  'line-color': ['get', 'color'],
                  'line-width': [
                    'case',
                    ['==', ['get', 'id'], selectedAlertId ?? ''],
                    3,
                    1.6,
                  ],
                  'line-opacity': 0.95,
                }}
              />
            </Source>
          )}
          <Marker longitude={place.lon} latitude={place.lat}>
            <div className="nw-marker" />
          </Marker>
        </Map>
        {picker && picker.length > 1 && (
          <div
            role="listbox"
            aria-label="Alerts at this point"
            className="absolute left-2 top-2 z-10 max-h-[70%] w-64 max-w-[calc(100%-1rem)] overflow-y-auto rounded-lg border border-border bg-popover p-1.5 shadow-lg"
          >
            <div className="flex items-center justify-between px-1.5 py-1">
              <span className="text-[12px] font-medium">
                {picker.length} alerts here
              </span>
              <button
                type="button"
                aria-label="Close alert picker"
                className="cursor-pointer px-1 text-muted-foreground"
                onClick={() => setPicker(null)}
              >
                ×
              </button>
            </div>
            {picker.map((a) => (
              <button
                key={a.id}
                type="button"
                role="option"
                aria-selected={a.id === selectedAlertId}
                className="block w-full cursor-pointer rounded-md px-1.5 py-1.5 text-left hover:bg-muted"
                onClick={() => openAlert(a)}
                onMouseEnter={() => prefetchNwsAlert(a.id)}
                onFocus={() => prefetchNwsAlert(a.id)}
              >
                <span className="flex items-center gap-1.5 text-[12.5px] font-medium">
                  <span
                    aria-hidden
                    className="inline-block size-2.5 shrink-0 rounded-[3px] border"
                    style={{
                      backgroundColor: `${severityColor(a.severity)}55`,
                      borderColor: severityColor(a.severity),
                    }}
                  />
                  {a.event}
                  <span className="text-muted-foreground">{a.severity}</span>
                </span>
                {a.areaDesc && (
                  <span className="mt-0.5 line-clamp-1 block pl-4 text-[11.5px] text-muted-foreground">
                    {a.areaDesc}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
      {error ? (
        <p className="mt-3 text-[13px]" style={{ color: 'var(--muted-foreground)' }}>
          {error}
        </p>
      ) : (
        <div
          className="mt-3 flex items-center gap-2.5 text-[12.5px]"
          style={{ color: 'var(--muted-foreground)' }}
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPlaying((p) => !p)}
            disabled={!frames}
            aria-label={playing ? 'Pause radar animation' : 'Play radar animation'}
          >
            {playing ? 'Pause' : 'Play'}
          </Button>
          <input
            type="range"
            className="flex-1 min-w-0"
            min={0}
            max={Math.max(0, (frames?.frames.length ?? 1) - 1)}
            value={frameIdx}
            disabled={!frames}
            onChange={(e) => {
              setPlaying(false);
              setFrameIdx(Number(e.target.value));
            }}
            aria-label="Radar time"
          />
          <span className="whitespace-nowrap">{frames ? frameLabel : 'Loading...'}</span>
        </div>
      )}
      {totalAlertCount > 0 && (
        <div
          className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px]"
          style={{ color: 'var(--muted-foreground)' }}
        >
          {shapedCount > 0 ? (
            <>
              <Button
                size="sm"
                variant={showAlerts ? 'secondary' : 'outline'}
                onClick={() => setShowAlerts((v) => !v)}
                aria-pressed={showAlerts}
                aria-label={`Toggle alert shapes (${shapedCount} on map)`}
              >
                Alerts {showAlerts ? 'on' : 'off'} · {shapedCount}
              </Button>
              {showAlerts &&
                legendSeverities.map((severity) => {
                  const chip = (
                    <>
                      <span
                        aria-hidden
                        className="inline-block size-2.5 rounded-[3px] border"
                        style={{
                          backgroundColor: `${severityColor(severity)}55`,
                          borderColor: severityColor(severity),
                        }}
                      />
                      {severity}
                    </>
                  );
                  if (scope !== 'national') {
                    return (
                      <span key={severity} className="inline-flex items-center gap-1.5">
                        {chip}
                      </span>
                    );
                  }
                  const active = !severityFilter || severityFilter.has(severity);
                  return (
                    <button
                      key={severity}
                      type="button"
                      aria-pressed={active}
                      aria-label={`Toggle ${severity} alerts`}
                      className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5"
                      style={{ opacity: active ? 1 : 0.4 }}
                      onClick={() =>
                        setSeverityFilter((prev) => {
                          const next = new Set(prev ?? SEVERITY_ORDER);
                          if (next.has(severity)) next.delete(severity);
                          else next.add(severity);
                          return next.size === SEVERITY_ORDER.length ? null : next;
                        })
                      }
                    >
                      {chip}
                    </button>
                  );
                })}
              {showAlerts && zoneShapedCount > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="inline-block size-2.5 rounded-[3px] border border-dashed"
                    style={{ borderColor: 'currentColor' }}
                  />
                  dashed = area alert
                </span>
              )}
              {showAlerts && <span>Tap a shape for details</span>}
            </>
          ) : null}
          {zonesLoading && shapelessCount > 0 ? (
            <span>Loading area shapes...</span>
          ) : (
            shapelessCount > 0 && (
              <span>
                {shapelessCount} area alert{shapelessCount === 1 ? '' : 's'} without map shapes
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
}
