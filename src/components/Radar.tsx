// 3D radar: MapLibre GL JS (BSD) + free basemap + free DEM terrain +
// RainViewer radar tiles draped over the terrain. Lazy-loaded from App
// so MapLibre stays out of the initial bundle.
//
// Basemap: OpenFreeMap "liberty" vector style in light theme; Esri dark
// gray raster in dark theme (OpenFreeMap has no dark style). Terrain:
// Mapterhorn terrarium DEM tiles (free). All keyless.
import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

maplibregl.setWorkerUrl(workerUrl);
import { fetchRadarFrames, type Place, type RadarFrames } from '../lib/api';
import { Button } from '@/components/ui/button';

interface Props {
  place: Place;
  theme: 'dark' | 'light';
  timezone?: string;
  full?: boolean;
}

const DEM_TILES = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp';
const ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://openfreemap.org/">OpenFreeMap</a> · Terrain <a href="https://mapterhorn.com/attribution">Mapterhorn</a> · Radar <a href="https://www.rainviewer.com/">RainViewer</a>';

function darkStyle(): maplibregl.StyleSpecification {
  return {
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
}

export default function Radar({ place, theme, timezone, full }: Props) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const framesRef = useRef<RadarFrames | null>(null);
  const frameIdxRef = useRef(0);
  const is3dRef = useRef(true);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [frames, setFrames] = useState<RadarFrames | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const radarTileUrl = (data: RadarFrames, idx: number) => {
    const frame = data.frames[Math.min(idx, data.frames.length - 1)];
    return `${data.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
  };

  // (Re)add DEM + hillshade + radar layers after every style load.
  const addOverlays = (map: maplibregl.Map) => {
    if (!map.getSource('dem')) {
      map.addSource('dem', {
        type: 'raster-dem',
        tiles: [DEM_TILES],
        encoding: 'terrarium',
        tileSize: 512,
        maxzoom: 15,
        attribution: '© <a href="https://mapterhorn.com/attribution">Mapterhorn</a>',
      });
    }
    // Insert overlays below labels: first symbol layer (liberty) or the
    // Esri reference raster (dark style).
    const layers = map.getStyle().layers ?? [];
    const beforeId =
      layers.find((l: { type: string }) => l.type === 'symbol')?.id ??
      (map.getLayer('esri-dark-ref') ? 'esri-dark-ref' : undefined);
    if (!map.getLayer('hillshade')) {
      map.addLayer(
        {
          id: 'hillshade',
          type: 'hillshade',
          source: 'dem',
          paint: { 'hillshade-exaggeration': 0.5 },
        },
        beforeId,
      );
    }
    const data = framesRef.current;
    if (data && data.frames.length > 0 && !map.getSource('radar')) {
      map.addSource('radar', {
        type: 'raster',
        tiles: [radarTileUrl(data, frameIdxRef.current)],
        tileSize: 256,
        maxzoom: 7,
        attribution: 'Weather data by <a href="https://www.rainviewer.com/">RainViewer</a>',
      });
      map.addLayer(
        {
          id: 'radar',
          type: 'raster',
          source: 'radar',
          paint: { 'raster-opacity': 0.65, 'raster-fade-duration': 0 },
        },
        beforeId,
      );
    }
    if (is3dRef.current) {
      map.setTerrain({ source: 'dem', exaggeration: 1.3 });
    }
  };

  // Create map once.
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapEl.current,
      style: themeRef.current === 'light' ? 'https://tiles.openfreemap.org/styles/liberty' : darkStyle(),
      center: [place.lon, place.lat],
      zoom: 8,
      pitch: 50,
      maxPitch: 70,
      attributionControl: { compact: false, customAttribution: ATTRIBUTION },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    const el = document.createElement('div');
    el.className = 'nw-marker';
    markerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([place.lon, place.lat])
      .addTo(map);
    map.on('style.load', () => addOverlays(map));
    map.on('load', () => addOverlays(map));
    const ro = new ResizeObserver(() => map.resize());
    ro.observe(mapEl.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap follows theme.
  const firstTheme = useRef(true);
  useEffect(() => {
    if (firstTheme.current) {
      firstTheme.current = false;
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(theme === 'light' ? 'https://tiles.openfreemap.org/styles/liberty' : darkStyle());
    // style.load handler re-adds overlays + terrain.
  }, [theme]);

  // Recenter on location change.
  const firstPlace = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markerRef.current?.setLngLat([place.lon, place.lat]);
    if (firstPlace.current) {
      firstPlace.current = false;
      return;
    }
    map.flyTo({ center: [place.lon, place.lat], zoom: Math.max(map.getZoom(), 8), duration: 900 });
  }, [place]);

  // Load RainViewer frames; refresh every 10 minutes.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchRadarFrames();
        if (cancelled) return;
        if (data.frames.length === 0) throw new Error('No radar frames available');
        framesRef.current = data;
        setFrames(data);
        setFrameIdx(data.frames.length - 1);
        frameIdxRef.current = data.frames.length - 1;
        setError(null);
        const map = mapRef.current;
        if (map) { if (map.isStyleLoaded()) addOverlays(map); else map.once('idle', () => addOverlays(map)); }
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Show selected frame.
  useEffect(() => {
    frameIdxRef.current = frameIdx;
    const map = mapRef.current;
    if (!map || !frames || frames.frames.length === 0) return;
    const src = map.getSource('radar') as maplibregl.RasterTileSource | undefined;
    if (src) {
      src.setTiles([radarTileUrl(frames, frameIdx)]);
    } else if (map.isStyleLoaded()) {
      addOverlays(map);
    } else {
      map.once('idle', () => addOverlays(map));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frames, frameIdx]);

  // Playback.
  useEffect(() => {
    if (!playing || !frames) return;
    const id = window.setInterval(() => {
      setFrameIdx((i) => (i + 1) % frames.frames.length);
    }, 700);
    return () => window.clearInterval(id);
  }, [playing, frames]);

  const toggle3d = () => {
    const map = mapRef.current;
    const next = !is3d;
    setIs3d(next);
    is3dRef.current = next;
    if (!map) return;
    if (next) {
      if (map.getSource('dem')) map.setTerrain({ source: 'dem', exaggeration: 1.3 });
      map.easeTo({ pitch: 50, duration: 700 });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, duration: 700 });
    }
  };

  const frameTime = frames?.frames[Math.min(frameIdx, (frames?.frames.length ?? 1) - 1)]?.time;
  const frameLabel = frameTime
    ? new Date(frameTime * 1000).toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        ...(timezone ? { timeZone: timezone } : {}),
      })
    : '--';

  return (
    <div>
      <div
        ref={mapEl}
        className={`radar-map ${full ? 'full' : ''}`}
        role="img"
        aria-label={`3D weather radar map centered on ${place.name}`}
      />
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
          <Button
            size="sm"
            variant="outline"
            onClick={toggle3d}
            aria-pressed={is3d}
            aria-label="Toggle 3D terrain"
          >
            {is3d ? '3D' : '2D'}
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
    </div>
  );
}
