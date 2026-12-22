import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { fetchRadarFrames, type Place, type RadarFrames } from '../lib/api';
import { Button } from './ui/primitives';

interface Props {
  place: Place;
  theme: 'dark' | 'light';
  timezone?: string;
}

export default function Radar({ place, theme, timezone }: Props) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const baseRef = useRef<L.TileLayer | null>(null);
  const labelRef = useRef<L.TileLayer | null>(null);
  const radarRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const [frames, setFrames] = useState<RadarFrames | null>(null);
  const [frameIdx, setFrameIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create map once.
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const map = L.map(mapEl.current, {
      center: [place.lat, place.lon],
      zoom: 8,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    mapRef.current = map;
    // Labels/roads render above the radar layer.
    const labelsPane = map.createPane('labels');
    labelsPane.style.zIndex = '650';
    labelsPane.style.pointerEvents = 'none';
    markerRef.current = L.circleMarker([place.lat, place.lon], {
      radius: 6,
      color: '#09090b',
      weight: 2,
      fillColor: '#ffffff',
      fillOpacity: 1,
    }).addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Basemap follows theme.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (baseRef.current) baseRef.current.remove();
    if (labelRef.current) labelRef.current.remove();
    // Esri gray canvas basemaps (CARTO's free tiles now watermark without a key).
    const style = theme === 'light' ? 'World_Light_Gray' : 'World_Dark_Gray';
    const attribution =
      'Tiles &copy; <a href="https://www.esri.com/">Esri</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Radar <a href="https://www.rainviewer.com/">RainViewer</a>';
    baseRef.current = L.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${style}_Base/MapServer/tile/{z}/{y}/{x}`,
      { attribution, maxZoom: 12 },
    ).addTo(map);
    baseRef.current.bringToBack();
    labelRef.current = L.tileLayer(
      `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${style}_Reference/MapServer/tile/{z}/{y}/{x}`,
      { pane: 'labels', maxZoom: 12 },
    ).addTo(map);
  }, [theme]);

  // Recenter on location change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([place.lat, place.lon], Math.max(map.getZoom(), 8));
    markerRef.current?.setLatLng([place.lat, place.lon]);
  }, [place]);

  // Load RainViewer frames; refresh every 10 minutes.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await fetchRadarFrames();
        if (cancelled) return;
        if (data.frames.length === 0) throw new Error('No radar frames available');
        setFrames(data);
        setFrameIdx(data.frames.length - 1);
        setError(null);
      } catch {
        if (!cancelled) setError('Radar unavailable right now. The forecast above is unaffected.');
      }
    };
    load();
    const id = window.setInterval(load, 10 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Show selected frame.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !frames || frames.frames.length === 0) return;
    const frame = frames.frames[Math.min(frameIdx, frames.frames.length - 1)];
    const url = `${frames.host}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
    if (!radarRef.current) {
      radarRef.current = L.tileLayer(url, {
        opacity: 0.65,
        maxNativeZoom: 7,
        maxZoom: 12,
        attribution: 'Weather data by <a href="https://www.rainviewer.com/">RainViewer</a>',
      }).addTo(map);
    } else {
      radarRef.current.setUrl(url);
    }
  }, [frames, frameIdx]);

  // Playback.
  useEffect(() => {
    if (!playing || !frames) return;
    const id = window.setInterval(() => {
      setFrameIdx((i) => (i + 1) % frames.frames.length);
    }, 700);
    return () => window.clearInterval(id);
  }, [playing, frames]);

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
      <div ref={mapEl} className="radar-map" role="img" aria-label={`Weather radar map centered on ${place.name}`} />
      {error ? (
        <p className="mt-3 text-[13px]" style={{ color: 'var(--muted)' }}>
          {error}
        </p>
      ) : (
        <div className="mt-3 flex items-center gap-2.5 text-[12.5px]" style={{ color: 'var(--muted)' }}>
          <Button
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
    </div>
  );
}
