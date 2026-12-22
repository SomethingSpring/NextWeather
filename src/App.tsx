import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAirQuality,
  fetchAlerts,
  fetchFavoriteTemps,
  fetchForecast,
  reverseGeocode,
  searchPlaces,
  type AirQuality,
  type Forecast,
  type Place,
  type WeatherAlert,
} from './lib/api';
import {
  aqiInfo,
  dateLabel,
  daylightLabel,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatVisibility,
  formatWind,
  hourLabel,
  moonPhase,
  pressureTrend,
  snowfallToInches,
  summarizeNext24,
  timeLabel,
  uvLabel,
  weatherCodeInfo,
  windDirection,
  type SummaryHour,
  type Units,
} from './lib/weather';
import { AlertIcon, CheckIcon, ChevronIcon, LocateIcon, LogoIcon, SearchIcon, StarIcon, WeatherIcon } from './components/icons';
import { Badge, Button, Card, CardLabel, Skeleton } from './components/ui/primitives';
import Radar from './components/Radar';

type ThemePref = 'dark' | 'light' | 'system';

const SEED_FAVORITES: Place[] = [
  { id: 'fav-lakewood', name: 'Lakewood', admin1: 'CO', country: 'United States', lat: 39.7047, lon: -105.0814 },
  { id: 'fav-denver', name: 'Denver', admin1: 'CO', country: 'United States', lat: 39.7392, lon: -104.9903 },
  { id: 'fav-boulder', name: 'Boulder', admin1: 'CO', country: 'United States', lat: 40.015, lon: -105.2705 },
  { id: 'fav-colorado-springs', name: 'Colorado Springs', admin1: 'CO', country: 'United States', lat: 38.8339, lon: -104.8214 },
];

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage full or unavailable; app still works
  }
}

function samePlace(a: Place, b: Place): boolean {
  return a.id === b.id || (Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.01);
}

function clockInZone(epochMs: number, timeZone?: string): string {
  try {
    return new Date(epochMs).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return new Date(epochMs).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
}

function chipLabel(p: Place): string {
  return p.admin1 && p.admin1.length <= 3 ? `${p.name}, ${p.admin1}` : p.name;
}

function currentHourIndex(f: Forecast): number {
  const now = f.current.time.slice(0, 13);
  let idx = 0;
  f.hourly.time.forEach((t, i) => {
    if (t.slice(0, 13) <= now) idx = i;
  });
  return idx;
}

interface CachedBundle {
  fetchedAt: number;
  forecast: Forecast;
  aqi: AirQuality | null;
  alerts: WeatherAlert[] | null;
}

export default function App() {
  // Geolocation-first: only when no saved location exists yet. A saved last
  // location or favorite selection is never overridden on later loads.
  const [hasSavedLocation] = useState(() => {
    try {
      return localStorage.getItem('nw:location') != null;
    } catch {
      return false;
    }
  });
  const [place, setPlaceState] = useState<Place>(() => load('nw:location', SEED_FAVORITES[0]));
  const [locationChosen, setLocationChosen] = useState(hasSavedLocation);
  const chosenRef = useRef(hasSavedLocation);
  const setPlace = useCallback((p: Place) => {
    chosenRef.current = true;
    setLocationChosen(true);
    setPlaceState(p);
  }, []);
  const [favorites, setFavorites] = useState<Place[]>(() => load('nw:favorites', SEED_FAVORITES));
  const [units, setUnits] = useState<Units>(() => load('nw:units', 'imperial'));
  const [themePref, setThemePref] = useState<ThemePref>(() => load('nw:theme', 'dark'));
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true,
  );
  const [route, setRoute] = useState(window.location.pathname);

  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [aqi, setAqi] = useState<AirQuality | null>(null);
  const [alerts, setAlerts] = useState<WeatherAlert[] | null>(null);
  const [alertsUnavailable, setAlertsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [favTemps, setFavTemps] = useState<Map<string, number>>(new Map());
  const [expandedDay, setExpandedDay] = useState<number | null>(null);

  const theme = themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref;
  const abortRef = useRef<AbortController | null>(null);
  const placeRef = useRef(place);
  placeRef.current = place;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (locationChosen) save('nw:location', place);
  }, [place, locationChosen]);

  // First load with no saved location: ask for geolocation once. Granted ->
  // use it (reverse-labeled). Denied/unavailable/timeout -> keep the
  // Lakewood fallback and remember that, without nagging again.
  useEffect(() => {
    if (hasSavedLocation || !navigator.geolocation) {
      if (!hasSavedLocation) setLocationChosen(true);
      return;
    }
    let cancelled = false;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const p = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        // Never override a place the user picked while the prompt was open.
        if (!cancelled && !chosenRef.current) setPlace(p);
      },
      () => {
        if (!cancelled && !chosenRef.current) {
          chosenRef.current = true;
          setLocationChosen(true); // remember Lakewood fallback
        }
      },
      { timeout: 8000, maximumAge: 10 * 60 * 1000 },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => save('nw:favorites', favorites), [favorites]);
  useEffect(() => save('nw:units', units), [units]);
  useEffect(() => save('nw:theme', themePref), [themePref]);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState(null, '', path);
    setRoute(path);
    window.scrollTo({ top: 0 });
  }, []);

  const loadData = useCallback(async (target: Place) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const cacheKey = `nw:cache:${target.lat.toFixed(3)},${target.lon.toFixed(3)}`;
    const cached = load<CachedBundle | null>(cacheKey, null);
    if (cached) {
      setForecast(cached.forecast);
      setAqi(cached.aqi);
      setAlerts(cached.alerts);
      setFetchedAt(cached.fetchedAt);
      setStale(true);
    }
    setLoading(true);
    try {
      const [fc, aq, al] = await Promise.allSettled([
        fetchForecast(target, controller.signal),
        fetchAirQuality(target, controller.signal),
        fetchAlerts(target, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      if (fc.status === 'rejected') throw fc.reason;
      const now = Date.now();
      const nextAqi = aq.status === 'fulfilled' ? aq.value : null;
      const nextAlerts = al.status === 'fulfilled' ? al.value : null;
      setForecast(fc.value);
      setAqi(nextAqi);
      setAlerts(nextAlerts);
      setAlertsUnavailable(al.status === 'rejected');
      setFetchedAt(now);
      setStale(false);
      setError(null);
      save(cacheKey, { fetchedAt: now, forecast: fc.value, aqi: nextAqi, alerts: nextAlerts } satisfies CachedBundle);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (cached) {
        setStale(true);
        setError('Could not refresh. Showing the last forecast we saved on this device.');
      } else {
        setForecast(null);
        setError(err instanceof Error ? err.message : 'Could not load the forecast.');
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setExpandedDay(null);
    loadData(place);
  }, [place, loadData]);

  // Auto-refresh every 15 minutes.
  useEffect(() => {
    const id = window.setInterval(() => loadData(placeRef.current), 15 * 60 * 1000);
    return () => window.clearInterval(id);
  }, [loadData]);

  useEffect(() => {
    let cancelled = false;
    fetchFavoriteTemps(favorites)
      .then((temps) => {
        if (!cancelled) setFavTemps(temps);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [favorites, fetchedAt]);

  const isFavorite = favorites.some((f) => samePlace(f, place));

  const toggleFavorite = () => {
    if (isFavorite) {
      setFavorites((favs) => favs.filter((f) => !samePlace(f, place)));
    } else {
      setFavorites((favs) => [...favs, place]);
    }
  };

  const cycleTheme = () => {
    setThemePref((t) => (t === 'dark' ? 'light' : t === 'light' ? 'system' : 'dark'));
  };

  if (route === '/privacy' || route === '/terms') {
    return (
      <div className="wrap">
        <Header
          units={units}
          themePref={themePref}
          onUnits={() => setUnits((u) => (u === 'imperial' ? 'metric' : 'imperial'))}
          onTheme={cycleTheme}
          onSelect={setPlace}
          onHome={() => navigate('/')}
          simple
        />
        {route === '/privacy' ? <PrivacyPage /> : <TermsPage />}
        <Footer navigate={navigate} />
      </div>
    );
  }

  return (
    <div className="wrap">
      <Header
        units={units}
        themePref={themePref}
        onUnits={() => setUnits((u) => (u === 'imperial' ? 'metric' : 'imperial'))}
        onTheme={cycleTheme}
        onSelect={setPlace}
        onHome={() => navigate('/')}
      />

      <nav className="mb-3.5 flex flex-wrap gap-2" aria-label="Saved locations">
        {favorites.map((fav) => (
          <div key={fav.id} className={`fav ${samePlace(fav, place) ? 'on' : ''}`}>
            <button
              type="button"
              className="cursor-pointer bg-transparent border-none p-0 font-inherit text-inherit"
              style={{ font: 'inherit', color: 'inherit' }}
              onClick={() => setPlace(fav)}
              aria-pressed={samePlace(fav, place)}
            >
              {chipLabel(fav)}{' '}
              <b>{favTemps.has(fav.id) ? formatTemp(favTemps.get(fav.id), units) : ''}</b>
            </button>
            <button
              type="button"
              className="remove"
              aria-label={`Remove ${chipLabel(fav)} from favorites`}
              onClick={() => setFavorites((favs) => favs.filter((f) => f.id !== fav.id))}
            >
              ×
            </button>
          </div>
        ))}
        <button type="button" className="fav" onClick={toggleFavorite} aria-pressed={isFavorite}>
          <StarIcon filled={isFavorite} />
          {isFavorite ? `Saved` : `Add ${place.name}`}
        </button>
      </nav>

      <AlertsBanner
        alerts={alerts}
        unavailable={alertsUnavailable}
        place={place}
        fetchedAt={fetchedAt}
        loading={loading && !forecast}
        timezone={forecast?.timezone}
      />

      {error && forecast && (
        <div className="alert" style={{ borderLeftColor: 'var(--warn)' }} role="status">
          <AlertIcon />
          <span>{error}</span>
        </div>
      )}

      {!forecast && loading && <DashboardSkeleton />}

      {!forecast && !loading && (
        <Card className="text-center py-12">
          <p className="font-semibold text-[17px]">Forecast unavailable</p>
          <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>
            {error ?? 'Something went wrong loading weather data.'}
          </p>
          <Button className="mt-4" onClick={() => loadData(place)}>
            Try again
          </Button>
        </Card>
      )}

      {forecast && (
        <Dashboard
          place={place}
          forecast={forecast}
          aqi={aqi}
          units={units}
          theme={theme}
          stale={stale}
          loading={loading}
          fetchedAt={fetchedAt}
          expandedDay={expandedDay}
          setExpandedDay={setExpandedDay}
        />
      )}

      <Footer navigate={navigate} />
    </div>
  );
}

function Header({
  units,
  themePref,
  onUnits,
  onTheme,
  onSelect,
  onHome,
  simple,
}: {
  units: Units;
  themePref: ThemePref;
  onUnits: () => void;
  onTheme: () => void;
  onSelect: (p: Place) => void;
  onHome: () => void;
  simple?: boolean;
}) {
  return (
    <header className="flex flex-wrap items-center gap-3 pt-1.5 pb-3.5">
      <button
        type="button"
        onClick={onHome}
        className="flex items-center gap-2.5 bg-transparent border-none cursor-pointer p-0"
        style={{ color: 'var(--text)' }}
        aria-label="NextWeather home"
      >
        <span
          className="grid place-items-center text-white"
          style={{
            width: 32,
            height: 32,
            borderRadius: 9,
            background: 'linear-gradient(135deg,#0ea5e9,#2563eb)',
          }}
        >
          <LogoIcon />
        </span>
        <span className="text-[18px] font-bold tracking-tight">NextWeather</span>
      </button>
      {!simple && <SearchBox onSelect={onSelect} />}
      <div className="flex gap-2 ml-auto">
        <Button onClick={onUnits} aria-label="Toggle units">
          {units === 'imperial' ? '°F / mph' : '°C / km/h'}
        </Button>
        <Button onClick={onTheme} aria-label="Toggle theme">
          {themePref === 'dark' ? 'Dark' : themePref === 'light' ? 'Light' : 'System'}
        </Button>
      </div>
    </header>
  );
}

function SearchBox({ onSelect }: { onSelect: (p: Place) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const id = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const found = await searchPlaces(query, controller.signal);
        setResults(found);
        setActive(0);
        setOpen(true);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [query]);

  const choose = (p: Place) => {
    onSelect(p);
    setQuery('');
    setResults([]);
    setOpen(false);
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const p = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
        onSelect(p);
      },
      () => {
        setLocating(false);
        setGeoError('Location permission denied. Search for a city instead.');
      },
      { timeout: 10000 },
    );
  };

  return (
    <div className="relative flex-1 min-w-[200px] max-w-[460px] max-md:order-3 max-md:max-w-none max-md:basis-full">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="absolute left-[11px] top-[10px]" style={{ color: 'var(--muted)' }}>
            <SearchIcon />
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => results.length && setOpen(true)}
            onBlur={() => window.setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, results.length - 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              }
              if (e.key === 'Enter' && results[active]) choose(results[active]);
            }}
            placeholder="Search city or ZIP..."
            aria-label="Search city or ZIP"
            className="w-full rounded-[10px] py-[9px] pr-3 pl-9 text-sm outline-none"
            style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }}
          />
          {open && results.length > 0 && (
            <div className="search-results" role="listbox" aria-label="Search results">
              {results.map((r, i) => (
                <button
                  key={r.id}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? 'active' : ''}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(r)}
                >
                  <span>{r.name}</span>
                  <span className="where">{[r.admin1, r.country].filter(Boolean).join(', ')}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <Button onClick={locate} aria-label="Use my location" title="Use my location">
          <LocateIcon />
          <span className="max-sm:hidden">{locating ? 'Locating...' : 'Locate'}</span>
        </Button>
      </div>
      {geoError && (
        <p className="mt-1.5 text-[12.5px]" style={{ color: 'var(--danger)' }} role="status">
          {geoError}
        </p>
      )}
    </div>
  );
}

function AlertsBanner({
  alerts,
  unavailable,
  place,
  fetchedAt,
  loading,
  timezone,
}: {
  alerts: WeatherAlert[] | null;
  unavailable: boolean;
  place: Place;
  fetchedAt: number | null;
  loading: boolean;
  timezone?: string;
}) {
  if (loading) return <Skeleton style={{ height: 44, marginBottom: 14 }} />;
  const checked = fetchedAt
    ? clockInZone(fetchedAt, timezone)
    : null;

  if (unavailable || alerts === null) {
    return (
      <div className="alert sev-unknown" role="status">
        <AlertIcon />
        <span>
          <b>Alerts unavailable</b> for {place.name} right now. National Weather Service alerts cover the US only;
          check weather.gov for official warnings.
        </span>
      </div>
    );
  }

  if (alerts.length === 0) {
    return (
      <div className="alert" role="status">
        <span style={{ color: 'var(--good)' }}>
          <CheckIcon />
        </span>
        <span>
          <b>No active alerts</b> for {place.name}. National Weather Service
          {checked ? ` checked ${checked}` : ''}.
        </span>
      </div>
    );
  }

  return (
    <div>
      {alerts.map((a) => (
        <div key={a.id} className={`alert sev-${a.severity.toLowerCase()}`} role="alert">
          <span style={{ color: 'var(--warn)' }}>
            <AlertIcon />
          </span>
          <details className="min-w-0 flex-1">
            <summary className="cursor-pointer">
              <b>{a.event}</b>
              {a.headline ? ` - ${a.headline}` : ''}
              {a.expires
                ? ` Until ${new Date(a.expires).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.`
                : ''}
            </summary>
            {a.description && <p className="mt-2 whitespace-pre-wrap">{a.description}</p>}
            {a.instruction && (
              <p className="mt-2 whitespace-pre-wrap">
                <b>What to do:</b> {a.instruction}
              </p>
            )}
            <p className="mt-2 text-[12px]">Issued by {a.senderName}. Not for life-safety decisions; follow official guidance.</p>
          </details>
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5" aria-label="Loading forecast">
      <Skeleton className="md:col-span-2" style={{ height: 220 }} />
      <Skeleton className="md:col-span-2" style={{ height: 180 }} />
      <Skeleton className="md:col-span-2" style={{ height: 200 }} />
      <Skeleton style={{ height: 380 }} />
      <Skeleton style={{ height: 380 }} />
    </div>
  );
}

function Dashboard({
  place,
  forecast: f,
  aqi,
  units,
  theme,
  stale,
  loading,
  fetchedAt,
  expandedDay,
  setExpandedDay,
}: {
  place: Place;
  forecast: Forecast;
  aqi: AirQuality | null;
  units: Units;
  theme: 'dark' | 'light';
  stale: boolean;
  loading: boolean;
  fetchedAt: number | null;
  expandedDay: number | null;
  setExpandedDay: (i: number | null) => void;
}) {
  const nowIdx = currentHourIndex(f);
  const cur = f.current;
  const info = weatherCodeInfo(cur.weather_code, cur.is_day === 1);
  const today = dateLabel(f.daily.time[0]);
  const tzAbbr = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: f.timezone, timeZoneName: 'short' }).formatToParts(
        new Date(),
      );
      return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    } catch {
      return '';
    }
  }, [f.timezone]);

  const summaryHours: SummaryHour[] = useMemo(
    () =>
      f.hourly.time.slice(nowIdx, nowIdx + 24).map((t, k) => {
        const i = nowIdx + k;
        return {
          time: t,
          tempF: f.hourly.temperature_2m[i],
          precipProb: f.hourly.precipitation_probability[i],
          precipIn: f.hourly.precipitation[i],
          snowfallIn: snowfallToInches(f.hourly.snowfall[i], f.hourlyUnits.snowfall),
          weatherCode: f.hourly.weather_code[i],
          windGustMph: f.hourly.wind_gusts_10m[i],
          cloudCover: f.hourly.cloud_cover[i],
        };
      }),
    [f, nowIdx],
  );
  const summary = summarizeNext24(summaryHours, units);
  const moon = moonPhase(new Date());
  const dewPoint = f.hourly.dew_point_2m[nowIdx];
  const visibility = f.hourly.visibility[nowIdx];
  const uvNow = f.hourly.uv_index[nowIdx];
  const trend = pressureTrend(f.hourly.pressure_msl.slice(Math.max(0, nowIdx - 3), nowIdx + 1));
  const gustNext12 = Math.max(0, ...f.hourly.wind_gusts_10m.slice(nowIdx, nowIdx + 12).map((g) => g ?? 0));
  const snowToday = snowfallToInches(f.daily.snowfall_sum[0], f.dailyUnits.snowfall_sum);

  return (
    <main className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
      <Card className="md:col-span-2">
        <div className="flex flex-wrap justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold">
              {place.name}
              {place.admin1 ? `, ${place.admin1}` : ''}{' '}
              <span className="font-medium" style={{ color: 'var(--muted)' }}>
                · {today.weekday}, {today.short} · {timeLabel(cur.time)} {tzAbbr}
              </span>
              {stale && (
                <>
                  {' '}
                  <Badge tone="stale">Stale data</Badge>
                </>
              )}
              {loading && !stale && (
                <>
                  {' '}
                  <Badge>Updating...</Badge>
                </>
              )}
            </div>
            <div className="text-[84px] max-md:text-[64px] font-[750] leading-[1.05] tracking-[-0.04em]">
              {formatTemp(cur.temperature_2m, units)}
            </div>
            <div className="text-[17px] font-semibold">{info.label}</div>
            <div className="mt-1 text-[13.5px]" style={{ color: 'var(--muted)' }}>
              Feels like {formatTemp(cur.apparent_temperature, units)} · H{' '}
              {formatTemp(f.daily.temperature_2m_max[0], units)} / L {formatTemp(f.daily.temperature_2m_min[0], units)}
              {fetchedAt
                ? ` · Updated ${clockInZone(fetchedAt, f.timezone)}`
                : ''}
            </div>
          </div>
          <div className="self-center max-md:self-start" style={{ color: 'var(--accent)' }}>
            <WeatherIcon kind={info.icon} size={110} strokeWidth={1.3} />
          </div>
        </div>
        <div
          className="mt-3.5 rounded-xl border px-3.5 py-3 text-sm"
          style={{ background: 'var(--card2)', borderColor: 'var(--border)' }}
        >
          <b style={{ color: 'var(--accent)' }}>Next 24 hours:</b> {summary}
        </div>
      </Card>

      <Card className="md:col-span-2">
        <CardLabel>Hourly · next 24 hours</CardLabel>
        <div className="hours">
          {summaryHours.map((h, k) => {
            const i = nowIdx + k;
            const hi = weatherCodeInfo(h.weatherCode, (f.hourly.is_day[i] ?? 1) === 1);
            return (
              <div key={h.time} className={`hour ${k === 0 ? 'now' : ''}`}>
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--muted)' }}>
                  {k === 0 ? 'Now' : hourLabel(h.time)}
                </div>
                <div className="my-1.5 flex justify-center" style={{ color: 'var(--accent)' }}>
                  <WeatherIcon kind={hi.icon} size={22} />
                </div>
                <div className="font-bold">{formatTemp(h.tempF, units)}</div>
                <div className="text-[11.5px] font-semibold" style={{ color: 'var(--accent)' }}>
                  {h.precipProb != null ? `${Math.round(h.precipProb)}%` : '--'}
                </div>
              </div>
            );
          })}
        </div>
        <TempChart temps={summaryHours.map((h) => h.tempF)} probs={summaryHours.map((h) => h.precipProb)} />
      </Card>

      <Card className="md:col-span-2">
        <CardLabel>Conditions</CardLabel>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <Detail
            k="Wind"
            v={`${windDirection(cur.wind_direction_10m)} ${formatWind(cur.wind_speed_10m, units)}`}
            s={`Gusts to ${formatWind(Math.max(cur.wind_gusts_10m, gustNext12), units)} in next 12h`}
          />
          <Detail
            k="Humidity"
            v={`${Math.round(cur.relative_humidity_2m)}%`}
            s={`Dew point ${formatTemp(dewPoint, units)}`}
          />
          <Detail k="Pressure" v={formatPressure(cur.pressure_msl, units)} s={trend} />
          <Detail
            k="UV index"
            v={uvNow != null ? `${Math.round(uvNow)} ${uvLabel(uvNow)}` : '--'}
            s={`Peak ${f.daily.uv_index_max[0] != null ? Math.round(f.daily.uv_index_max[0]) : '--'} today`}
          />
          <Detail k="Visibility" v={formatVisibility(visibility, units)} s={info.label} />
          <Detail
            k="Precip today"
            v={formatPrecip(f.daily.precipitation_sum[0], units)}
            s={
              snowToday != null && snowToday >= 0.1
                ? `Snow ${formatPrecip(snowToday, units)}, ${Math.round(f.daily.precipitation_probability_max[0] ?? 0)}% chance`
                : `${Math.round(f.daily.precipitation_probability_max[0] ?? 0)}% chance of precip`
            }
          />
          <Detail k="Cloud cover" v={`${Math.round(cur.cloud_cover)}%`} s={cur.cloud_cover > 70 ? 'Mostly cloudy' : cur.cloud_cover > 30 ? 'Partly cloudy' : 'Mostly clear'} />
          <Detail
            k="Moon"
            v={moon.name}
            s={`${Math.round(moon.illumination * 100)}% illuminated`}
          />
        </div>
      </Card>

      <Card>
        <CardLabel>Radar · past 2 hours</CardLabel>
        <Radar place={place} theme={theme} timezone={f.timezone} />
      </Card>

      <div className="grid gap-3.5 content-start">
        <AirQualityCard aqi={aqi} />
        <SunCard forecast={f} />
      </div>

      <Card className="md:col-span-2">
        <CardLabel>10-day forecast</CardLabel>
        <DailyList
          forecast={f}
          units={units}
          expandedDay={expandedDay}
          setExpandedDay={setExpandedDay}
        />
      </Card>
    </main>
  );
}

function Detail({ k, v, s }: { k: string; v: string; s: string }) {
  return (
    <div
      className="rounded-xl border p-3 min-w-0"
      style={{ background: 'var(--card2)', borderColor: 'var(--border)' }}
    >
      <div
        className="text-[11px] font-bold uppercase tracking-[0.06em]"
        style={{ color: 'var(--muted)' }}
      >
        {k}
      </div>
      <div className="mt-1 text-[19px] font-bold break-words">{v}</div>
      <div className="text-xs" style={{ color: 'var(--muted)' }}>
        {s}
      </div>
    </div>
  );
}

function TempChart({ temps, probs }: { temps: Array<number | null>; probs: Array<number | null> }) {
  const vals = temps.filter((t): t is number => t != null);
  if (vals.length < 2) return null;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = Math.max(1, max - min);
  const W = 720;
  const H = 90;
  const points = temps
    .map((t, i) => {
      if (t == null) return null;
      const x = 20 + (i / (temps.length - 1)) * (W - 40);
      const y = 14 + (1 - (t - min) / span) * 48;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .filter(Boolean)
    .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={90} preserveAspectRatio="none" aria-hidden="true" className="mt-2.5">
      {probs.map((p, i) => {
        if (p == null || p <= 0) return null;
        const x = 20 + (i / (temps.length - 1)) * (W - 40);
        const h = (p / 100) * 22;
        return <rect key={i} x={x - 7} y={H - h} width={14} height={h} fill="#38bdf8" opacity={0.35} rx={2} />;
      })}
      <polygon points={`${points} ${W - 20},${H} 20,${H}`} fill="#38bdf8" opacity={0.1} />
      <polyline points={points} fill="none" stroke="#38bdf8" strokeWidth={2.5} strokeLinejoin="round" />
    </svg>
  );
}

function AirQualityCard({ aqi }: { aqi: AirQuality | null }) {
  const info = aqiInfo(aqi?.usAqi);
  const pos = aqi?.usAqi != null ? Math.min(100, (aqi.usAqi / 300) * 100) : 0;
  return (
    <Card>
      <CardLabel>Air quality</CardLabel>
      {aqi?.usAqi == null ? (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Air quality data unavailable for this location right now.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <div className="text-[44px] font-[750] leading-none" style={{ color: info.color }}>
              {Math.round(aqi.usAqi)}
            </div>
            <div>
              <b>{info.label}</b>
              <div className="text-[13.5px]" style={{ color: 'var(--muted)' }}>
                US AQI
                {aqi.pm25 != null ? ` · PM2.5 ${aqi.pm25.toFixed(1)} µg/m³` : ''}
                {aqi.ozone != null ? ` · ozone ${Math.round(aqi.ozone)} µg/m³` : ''}
                <br />
                {aqi.pollen != null
                  ? `Pollen ${aqi.pollen.toFixed(0)} grains/m³`
                  : 'Pollen data not available here'}
              </div>
            </div>
          </div>
          <div className="meter" aria-hidden="true">
            <i style={{ left: `${pos}%` }} />
          </div>
        </>
      )}
    </Card>
  );
}

function SunCard({ forecast: f }: { forecast: Forecast }) {
  const sunrise = f.daily.sunrise[0];
  const sunset = f.daily.sunset[0];
  const toMins = (iso: string) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
  const rise = toMins(sunrise);
  const set = toMins(sunset);
  const now = toMins(f.current.time);
  const frac = set > rise ? Math.min(1, Math.max(0, (now - rise) / (set - rise))) : 0;
  const isDay = now >= rise && now <= set;
  const angle = Math.PI * (1 - frac);
  const cx = 160 + 145 * Math.cos(angle);
  const cy = 62 - 52 * Math.sin(angle);
  return (
    <Card>
      <CardLabel>Sun</CardLabel>
      <svg viewBox="0 0 320 70" width="100%" aria-hidden="true">
        <path d="M15 62 A150 62 0 0 1 305 62" fill="none" stroke="#fbbf24" strokeWidth={2.5} strokeDasharray="5 5" />
        {isDay && <circle cx={cx} cy={cy} r={9} fill="#fbbf24" />}
        <line x1={0} y1={62} x2={320} y2={62} stroke="var(--border)" />
      </svg>
      <div className="mt-1.5 flex justify-between text-center">
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--muted)' }}>
            Sunrise
          </div>
          <div className="text-[19px] font-bold">{timeLabel(sunrise)}</div>
        </div>
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--muted)' }}>
            Daylight
          </div>
          <div className="text-[19px] font-bold">{daylightLabel(sunrise, sunset)}</div>
        </div>
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: 'var(--muted)' }}>
            Sunset
          </div>
          <div className="text-[19px] font-bold">{timeLabel(sunset)}</div>
        </div>
      </div>
      {!isDay && (
        <p className="mt-2 text-center text-[12.5px]" style={{ color: 'var(--muted)' }}>
          Night - next sunrise {timeLabel(sunrise)}
        </p>
      )}
    </Card>
  );
}

function DailyList({
  forecast: f,
  units,
  expandedDay,
  setExpandedDay,
}: {
  forecast: Forecast;
  units: Units;
  expandedDay: number | null;
  setExpandedDay: (i: number | null) => void;
}) {
  const lows = f.daily.temperature_2m_min.filter((v): v is number => v != null);
  const highs = f.daily.temperature_2m_max.filter((v): v is number => v != null);
  const scaleLo = Math.min(...lows);
  const scaleHi = Math.max(...highs);
  const span = Math.max(1, scaleHi - scaleLo);

  return (
    <div>
      {f.daily.time.map((date, i) => {
        const label = dateLabel(date);
        const info = weatherCodeInfo(f.daily.weather_code[i], true);
        const lo = f.daily.temperature_2m_min[i];
        const hi = f.daily.temperature_2m_max[i];
        const left = lo != null ? ((lo - scaleLo) / span) * 100 : 0;
        const width = lo != null && hi != null ? Math.max(3, ((hi - lo) / span) * 100) : 0;
        const expanded = expandedDay === i;
        const dayHours = f.hourly.time
          .map((t, hi2) => ({ t, i: hi2 }))
          .filter(({ t }) => t.startsWith(date));
        const snow = snowfallToInches(f.daily.snowfall_sum[i], f.dailyUnits.snowfall_sum);
        return (
          <div key={date} style={{ borderBottom: i < f.daily.time.length - 1 ? '1px solid var(--border)' : 'none' }}>
            <button
              type="button"
              className="day-row"
              style={{ borderBottom: 'none' }}
              onClick={() => setExpandedDay(expanded ? null : i)}
              aria-expanded={expanded}
            >
              <span className="text-sm font-semibold">
                {i === 0 ? 'Today' : label.weekday}
                <span className="block text-xs font-medium" style={{ color: 'var(--muted)' }}>
                  {label.short}
                </span>
              </span>
              <span style={{ color: 'var(--accent2)' }}>
                <WeatherIcon kind={info.icon} size={22} />
              </span>
              <span className="text-[12.5px] font-semibold" style={{ color: 'var(--accent)' }}>
                {f.daily.precipitation_probability_max[i] != null
                  ? `${Math.round(f.daily.precipitation_probability_max[i] as number)}%`
                  : '--'}
              </span>
              <span className="bar" aria-hidden="true">
                <i style={{ left: `${left}%`, width: `${width}%` }} />
              </span>
              <span className="text-right text-sm font-bold whitespace-nowrap">
                {formatTemp(lo, units)} <span style={{ color: 'var(--muted)', fontWeight: 500 }}>/</span>{' '}
                {formatTemp(hi, units)}
              </span>
              <span style={{ color: 'var(--muted)' }}>
                <ChevronIcon open={expanded} />
              </span>
            </button>
            {expanded && (
              <div className="px-1 pb-4">
                <p className="text-sm font-semibold">
                  {info.label}
                  <span className="font-medium" style={{ color: 'var(--muted)' }}>
                    {' '}
                    · feels like {formatTemp(f.daily.apparent_temperature_min[i], units)} to{' '}
                    {formatTemp(f.daily.apparent_temperature_max[i], units)} · wind{' '}
                    {windDirection(f.daily.wind_direction_10m_dominant[i])}{' '}
                    {formatWind(f.daily.wind_speed_10m_max[i], units)}, gusts{' '}
                    {formatWind(f.daily.wind_gusts_10m_max[i], units)} · UV peak{' '}
                    {f.daily.uv_index_max[i] != null ? Math.round(f.daily.uv_index_max[i] as number) : '--'} (
                    {uvLabel(f.daily.uv_index_max[i])}) · precip {formatPrecip(f.daily.precipitation_sum[i], units)}
                    {snow != null && snow >= 0.1 ? ` · snow ${formatPrecip(snow, units)}` : ''} · sunrise{' '}
                    {timeLabel(f.daily.sunrise[i])}, sunset {timeLabel(f.daily.sunset[i])}
                  </span>
                </p>
                {dayHours.length > 0 && (
                  <div className="hours mt-3">
                    {dayHours.map(({ t, i: hi2 }) => {
                      const hInfo = weatherCodeInfo(f.hourly.weather_code[hi2], (f.hourly.is_day[hi2] ?? 1) === 1);
                      return (
                        <div key={t} className="hour">
                          <div className="text-[11.5px] font-semibold" style={{ color: 'var(--muted)' }}>
                            {hourLabel(t)}
                          </div>
                          <div className="my-1.5 flex justify-center" style={{ color: 'var(--accent)' }}>
                            <WeatherIcon kind={hInfo.icon} size={22} />
                          </div>
                          <div className="font-bold">{formatTemp(f.hourly.temperature_2m[hi2], units)}</div>
                          <div className="text-[11.5px] font-semibold" style={{ color: 'var(--accent)' }}>
                            {f.hourly.precipitation_probability[hi2] != null
                              ? `${Math.round(f.hourly.precipitation_probability[hi2] as number)}%`
                              : '--'}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Footer({ navigate }: { navigate: (path: string) => void }) {
  return (
    <footer
      className="mt-6 flex flex-wrap justify-between gap-3.5 text-[12.5px]"
      style={{ color: 'var(--muted)' }}
    >
      <span>
        Data:{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
          Open-Meteo
        </a>{' '}
        ·{' '}
        <a href="https://www.weather.gov/" target="_blank" rel="noreferrer" className="underline">
          National Weather Service
        </a>{' '}
        ·{' '}
        <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer" className="underline">
          RainViewer
        </a>{' '}
        ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
          OpenStreetMap
        </a>{' '}
        ·{' '}
        <a href="https://www.esri.com/" target="_blank" rel="noreferrer" className="underline">
          Esri
        </a>
      </span>
      <span>Not for life-safety decisions. Check NWS for warnings.</span>
      <span>
        <a
          href="/privacy"
          onClick={(e) => {
            e.preventDefault();
            navigate('/privacy');
          }}
          className="underline"
        >
          Privacy
        </a>{' '}
        ·{' '}
        <a
          href="/terms"
          onClick={(e) => {
            e.preventDefault();
            navigate('/terms');
          }}
          className="underline"
        >
          Terms
        </a>
      </span>
    </footer>
  );
}

function PrivacyPage() {
  return (
    <main className="prose-page card">
      <h1>Privacy</h1>
      <p>Last updated December 22, 2026.</p>
      <h2>The short version</h2>
      <p>
        NextWeather has no accounts and sets no tracking cookies. Your saved locations, units, and theme are stored
        in your own browser (localStorage) and never sent to us, because there is no "us" server collecting them: the
        site is a static app that talks directly to public weather data providers from your browser.
      </p>
      <h2>Location</h2>
      <ul>
        <li>Searching for a city sends that search text to Open-Meteo's geocoding service.</li>
        <li>US ZIP code searches are sent to Zippopotam to resolve the ZIP to coordinates.</li>
        <li>
          On your first visit we ask your browser for your location so the forecast opens where you are; if you
          decline, we default to Lakewood, Colorado and do not ask again. The Locate button re-runs this any time.
          Your coordinates are used to fetch the forecast and to look up a place name (BigDataCloud reverse
          geocoding). They are stored only in your browser as your last location, and you can clear them any time by
          clearing site data.
        </li>
      </ul>
      <h2>Third-party data providers</h2>
      <p>
        Forecast and air-quality requests go to Open-Meteo, alerts to the National Weather Service (api.weather.gov),
        radar tiles to RainViewer, and map tiles to Esri/OpenStreetMap. Each provider sees your IP address and the
        coordinates you asked about, under their own privacy policies. We do not sell or share anything ourselves.
      </p>
      <h2>Offline cache</h2>
      <p>
        The last forecast for each location you view is cached in your browser so the app still shows something
        offline. Clear your browser site data to remove it.
      </p>
    </main>
  );
}

function TermsPage() {
  return (
    <main className="prose-page card">
      <h1>Terms</h1>
      <p>Last updated December 22, 2026.</p>
      <h2>Use of this site</h2>
      <p>
        NextWeather is a free, non-commercial weather dashboard provided as-is, without warranties of any kind.
        Weather data comes from Open-Meteo, the National Weather Service, and RainViewer, and forecasts can be wrong,
        delayed, or unavailable.
      </p>
      <h2>Not for life-safety decisions</h2>
      <p>
        Do not rely on this site for decisions where safety is at stake. For official warnings and guidance, use the
        National Weather Service at weather.gov and follow instructions from local authorities.
      </p>
      <h2>Data attribution</h2>
      <ul>
        <li>
          Forecast and air-quality data by <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0).
        </li>
        <li>Alerts by the National Weather Service / NOAA (public domain).</li>
        <li>
          Radar by <a href="https://www.rainviewer.com/">RainViewer</a>.
        </li>
        <li>
          Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, tiles by{' '}
          <a href="https://www.esri.com/">Esri</a>.
        </li>
      </ul>
      <h2>Changes</h2>
      <p>These terms may change as the site grows. The date above will change when they do.</p>
    </main>
  );
}
