// NextWeather main site: shadcn dashboard-01 layout (collapsible sidebar,
// SidebarInset, header with trigger + search) with selectable data views.
// 3D radar (MapLibre) is lazy-loaded so it stays out of the initial bundle.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChartArea,
  Sparkles,
  Clock,
  Gauge,
  LayoutDashboard,
  LocateFixed,
  Monitor,
  Moon,
  Plus,
  Radar as RadarIcon,
  Search,
  Star,
  Sun,
  SunMoon,
  TriangleAlert,
  Wind,
  X,
} from 'lucide-react';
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
import { AlertIcon, CheckIcon, ChevronIcon, LogoIcon, WeatherIcon } from './components/icons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { parseAlerts, type ParsedAlert } from './lib/alerts';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';

const Radar = lazy(() => import('./components/Radar'));

type ThemePref = 'dark' | 'light' | 'system';
type View = 'overview' | 'hourly' | 'daily' | 'radar' | 'conditions' | 'air' | 'sunmoon' | 'alerts' | 'history';

const NAV: Array<{ view: View; label: string; icon: typeof LayoutDashboard }> = [
  { view: 'overview', label: 'Overview', icon: LayoutDashboard },
  { view: 'hourly', label: 'Hourly', icon: Clock },
  { view: 'daily', label: '10-Day', icon: CalendarDays },
  { view: 'radar', label: 'Radar', icon: RadarIcon },
  { view: 'conditions', label: 'Conditions', icon: Gauge },
  { view: 'air', label: 'Air Quality', icon: Wind },
  { view: 'sunmoon', label: 'Sun & Moon', icon: SunMoon },
  { view: 'alerts', label: 'Alerts', icon: TriangleAlert },
  { view: 'history', label: 'History', icon: ChartArea },
];

function viewFromHash(): View {
  const v = window.location.hash.replace(/^#\/?/, '') as View;
  return NAV.some((n) => n.view === v) ? v : 'overview';
}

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
  const [view, setViewState] = useState<View>(viewFromHash);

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
    document.documentElement.classList.toggle('dark', theme === 'dark');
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
    const onPop = () => {
      setRoute(window.location.pathname);
      setViewState(viewFromHash());
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onPop);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState(null, '', path);
    setRoute(path);
    window.scrollTo({ top: 0 });
  }, []);

  const setView = useCallback((v: View) => {
    setViewState(v);
    window.history.replaceState(null, '', v === 'overview' ? window.location.pathname : `#/${v}`);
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

  const alertCount = alerts?.length ?? 0;
  const isLegal = route === '/privacy' || route === '/terms';

  return (
    <TooltipProvider>
    <SidebarProvider>
      <AppSidebar
        view={view}
        setView={(v) => {
          if (isLegal) navigate('/');
          setView(v);
        }}
        alertCount={alertCount}
        place={place}
        favorites={favorites}
        favTemps={favTemps}
        units={units}
        isFavorite={isFavorite}
        onSelect={setPlace}
        onRemoveFavorite={(id) => setFavorites((favs) => favs.filter((f) => f.id !== id))}
        onToggleFavorite={toggleFavorite}
        onHome={() => {
          navigate('/');
          setView('overview');
        }}
      />
      <SidebarInset>
        <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mr-1 h-5" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold leading-tight">
              {isLegal ? (route === '/privacy' ? 'Privacy' : 'Terms') : chipLabel(place)}
            </div>
            <div className="truncate text-xs leading-tight text-muted-foreground">
              {isLegal ? 'NextWeather' : NAV.find((n) => n.view === view)?.label}
            </div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden w-72 lg:block">
              <SearchBox onSelect={setPlace} compact />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setUnits((u) => (u === 'imperial' ? 'metric' : 'imperial'))}
              aria-label="Toggle units"
            >
              {units === 'imperial' ? '°F / mph' : '°C / km/h'}
            </Button>
            <Button variant="outline" size="sm" onClick={cycleTheme} aria-label="Toggle theme">
              {themePref === 'dark' ? <Moon /> : themePref === 'light' ? <Sun /> : <Monitor />}
              <span className="max-sm:hidden">
                {themePref === 'dark' ? 'Dark' : themePref === 'light' ? 'Light' : 'System'}
              </span>
            </Button>
          </div>
        </header>

        <div className="mx-auto w-full max-w-6xl flex-1 p-3 sm:p-4">
          {isLegal ? (
            route === '/privacy' ? (
              <PrivacyPage />
            ) : (
              <TermsPage />
            )
          ) : (
            <>
              {view !== 'alerts' && (
                <AlertsBanner
                  alerts={alerts}
                  unavailable={alertsUnavailable}
                  place={place}
                  fetchedAt={fetchedAt}
                  loading={loading && !forecast}
                  timezone={forecast?.timezone}
                />
              )}
              {error && forecast && (
                <div className="alert" style={{ borderLeftColor: 'var(--warn)' }} role="status">
                  <AlertIcon />
                  <span>{error}</span>
                </div>
              )}
              {!forecast && loading && <DashboardSkeleton />}
              {!forecast && !loading && (
                <Card>
                  <CardContent className="py-12 text-center">
                    <p className="text-[17px] font-semibold">Forecast unavailable</p>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      {error ?? 'Something went wrong loading weather data.'}
                    </p>
                    <Button className="mt-4" onClick={() => loadData(place)}>
                      Try again
                    </Button>
                  </CardContent>
                </Card>
              )}
              {forecast && (
                <Views
                  view={view}
                  place={place}
                  forecast={forecast}
                  aqi={aqi}
                  alerts={alerts}
                  alertsUnavailable={alertsUnavailable}
                  units={units}
                  theme={theme}
                  stale={stale}
                  loading={loading}
                  fetchedAt={fetchedAt}
                  expandedDay={expandedDay}
                  setExpandedDay={setExpandedDay}
                />
              )}
            </>
          )}
          <Footer navigate={navigate} />
        </div>
      </SidebarInset>
    </SidebarProvider>
    </TooltipProvider>
  );
}

function AppSidebar({
  view,
  setView,
  alertCount,
  place,
  favorites,
  favTemps,
  units,
  isFavorite,
  onSelect,
  onRemoveFavorite,
  onToggleFavorite,
  onHome,
}: {
  view: View;
  setView: (v: View) => void;
  alertCount: number;
  place: Place;
  favorites: Place[];
  favTemps: Map<string, number>;
  units: Units;
  isFavorite: boolean;
  onSelect: (p: Place) => void;
  onRemoveFavorite: (id: string) => void;
  onToggleFavorite: () => void;
  onHome: () => void;
}) {
  const { isMobile, setOpenMobile } = useSidebar();
  const pick = (v: View) => {
    setView(v);
    if (isMobile) setOpenMobile(false);
  };
  const pickPlace = (p: Place) => {
    onSelect(p);
    if (isMobile) setOpenMobile(false);
  };
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" onClick={onHome} tooltip="NextWeather">
              <span
                className="grid size-8 shrink-0 place-items-center text-white"
                style={{ borderRadius: 9, background: 'linear-gradient(135deg,#0ea5e9,#2563eb)' }}
              >
                <LogoIcon />
              </span>
              <span className="truncate text-base font-bold tracking-tight">NextWeather</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="px-1 group-data-[collapsible=icon]:hidden">
          <SearchBox onSelect={pickPlace} compact />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Weather</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {NAV.map((item) => (
                <SidebarMenuItem key={item.view}>
                  <SidebarMenuButton
                    isActive={view === item.view}
                    tooltip={item.label}
                    onClick={() => pick(item.view)}
                  >
                    <item.icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                  {item.view === 'alerts' && alertCount > 0 && (
                    <SidebarMenuBadge>{alertCount}</SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Saved locations</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {favorites.map((fav) => (
                <SidebarMenuItem key={fav.id}>
                  <SidebarMenuButton
                    isActive={samePlace(fav, place)}
                    tooltip={chipLabel(fav)}
                    onClick={() => pickPlace(fav)}
                  >
                    <Star className={samePlace(fav, place) ? 'fill-current' : ''} />
                    <span className="truncate">{chipLabel(fav)}</span>
                    <span className="ml-auto text-xs font-semibold text-muted-foreground">
                      {favTemps.has(fav.id) ? formatTemp(favTemps.get(fav.id), units) : ''}
                    </span>
                  </SidebarMenuButton>
                  <SidebarMenuAction
                    aria-label={`Remove ${chipLabel(fav)} from favorites`}
                    onClick={() => onRemoveFavorite(fav.id)}
                  >
                    <X />
                  </SidebarMenuAction>
                </SidebarMenuItem>
              ))}
              <SidebarMenuItem>
                <SidebarMenuButton tooltip={isFavorite ? 'Saved' : `Add ${place.name}`} onClick={onToggleFavorite}>
                  {isFavorite ? <Star className="fill-current" /> : <Plus />}
                  <span className="truncate">{isFavorite ? 'Saved' : `Add ${place.name}`}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <p className="px-2 text-[11px] leading-snug text-muted-foreground group-data-[collapsible=icon]:hidden">
          Free public weather. No account, no tracking cookies.
        </p>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function SearchBox({ onSelect, compact }: { onSelect: (p: Place) => void; compact?: boolean }) {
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
    <div className="relative">
      <div className="flex gap-1.5">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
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
            className="h-9 w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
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
        <Button
          variant="outline"
          size={compact ? 'icon' : 'sm'}
          className="size-9 shrink-0"
          onClick={locate}
          aria-label="Use my location"
          title={locating ? 'Locating...' : 'Use my location'}
        >
          <LocateFixed />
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

function AlertDetailSheet({
  alert,
  onClose,
}: {
  alert: ParsedAlert | null;
  onClose: () => void;
}) {
  const [showRaw, setShowRaw] = useState(false);
  return (
    <Sheet
      open={alert !== null}
      onOpenChange={(open) => {
        if (!open) {
          setShowRaw(false);
          onClose();
        }
      }}
    >
      <SheetContent side="right" className="flex w-full flex-col sm:max-w-md">
        {alert && (
          <>
            <SheetHeader>
              <SheetTitle className="flex items-center gap-2">
                <span style={{ color: 'var(--warn)' }}>
                  <AlertIcon />
                </span>
                {alert.event}
              </SheetTitle>
              <SheetDescription>{alert.summaryLine}</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pb-6 text-[13.5px]">
              {alert.facts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {alert.facts.map((fact) => (
                    <Badge key={fact} variant="secondary">
                      {fact}
                    </Badge>
                  ))}
                </div>
              )}
              {alert.sections.map((s) => (
                <div key={s.label}>
                  <div className="nw-label" style={{ marginBottom: 4 }}>
                    {s.label}
                  </div>
                  <p className="text-muted-foreground">
                    {s.text}
                    {s.truncated ? '…' : ''}
                  </p>
                </div>
              ))}
              {alert.instruction && (
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <div className="nw-label" style={{ marginBottom: 4 }}>
                    What to do
                  </div>
                  <p>{alert.instruction}</p>
                </div>
              )}
              <button
                type="button"
                className="text-[12.5px] underline"
                onClick={() => setShowRaw((v) => !v)}
              >
                {showRaw ? 'Hide full NWS text' : 'Full NWS text'}
              </button>
              {showRaw && (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-border p-3 text-[11.5px] text-muted-foreground">
                  {[alert.raw.headline, alert.raw.description, alert.raw.instruction]
                    .filter(Boolean)
                    .join('\n\n')}
                </pre>
              )}
              <p className="text-[12px] text-muted-foreground">
                Issued by {alert.senderName}. Not for life-safety decisions; check{' '}
                <a href="https://www.weather.gov/" target="_blank" rel="noreferrer" className="underline">
                  weather.gov
                </a>{' '}
                and follow official guidance.
              </p>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function AlertsBanner({
  alerts,
  unavailable,
  place,
  fetchedAt,
  loading,
  timezone,
  detailed = false,
}: {
  alerts: WeatherAlert[] | null;
  unavailable: boolean;
  place: Place;
  fetchedAt: number | null;
  loading: boolean;
  timezone?: string;
  detailed?: boolean;
}) {
  const [selected, setSelected] = useState<ParsedAlert | null>(null);
  const parsed = useMemo(
    () => (alerts ? parseAlerts(alerts, timezone) : []),
    [alerts, timezone],
  );
  if (loading) return <Skeleton style={{ height: 44, marginBottom: 14 }} />;
  const checked = fetchedAt ? clockInZone(fetchedAt, timezone) : null;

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

  // Sections/instructions shared by a combined product render once.
  const sharedBlocks: Array<{ key: string; events: string; sections: ParsedAlert['sections']; instruction: string | null }> = [];
  if (detailed) {
    const byGroup = new Map<string, ParsedAlert[]>();
    for (const a of parsed) {
      if (a.groupId) byGroup.set(a.groupId, [...(byGroup.get(a.groupId) ?? []), a]);
    }
    for (const [groupId, members] of byGroup) {
      sharedBlocks.push({
        key: groupId,
        events: members.map((m) => m.event).join(', '),
        sections: members[0].sections.filter((s) => s.shared),
        instruction: members[0].instructionShared ? members[0].instruction : null,
      });
    }
  }

  return (
    <div>
      {parsed.map((a) => (
        <div key={a.id} className={`alert sev-${a.severity.toLowerCase()}`} role="alert">
          <span style={{ color: 'var(--warn)' }}>
            <AlertIcon />
          </span>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              className="block w-full cursor-pointer text-left"
              onClick={() => setSelected(a)}
              aria-label={`Details: ${a.summaryLine}`}
            >
              <span className="block">
                <b>{a.event}</b>
                {a.summaryLine.slice(a.event.length)}
              </span>
              {a.whatLine && (
                <span className="mt-0.5 line-clamp-2 block text-[12.5px]">{a.whatLine}</span>
              )}
            </button>
            {detailed && (
              <div className="mt-2 space-y-2">
                {a.facts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {a.facts.map((fact) => (
                      <Badge key={fact} variant="secondary">
                        {fact}
                      </Badge>
                    ))}
                  </div>
                )}
                {a.sections
                  .filter((s) => !s.shared && s.label !== 'What')
                  .map((s) => (
                    <p key={s.label} className="text-[12.5px]">
                      <b>{s.label}:</b> {s.text}
                      {s.truncated ? '…' : ''}
                    </p>
                  ))}
                {!a.groupId && a.instruction && (
                  <p className="text-[12.5px]">
                    <b>What to do:</b> {a.instruction}
                  </p>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            className="shrink-0 cursor-pointer text-[12px] underline"
            onClick={() => setSelected(a)}
          >
            Details
          </button>
        </div>
      ))}
      {sharedBlocks.map((block) => (
        <div key={block.key} className="alert sev-unknown" role="note">
          <span style={{ color: 'var(--warn)' }}>
            <AlertIcon />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[12.5px]">
              <b>Shared by {block.events}</b>
            </p>
            {block.sections.map((s) => (
              <p key={s.label} className="text-[12.5px]">
                <b>{s.label}:</b> {s.text}
                {s.truncated ? '…' : ''}
              </p>
            ))}
            {block.instruction && (
              <p className="text-[12.5px]">
                <b>What to do:</b> {block.instruction}
              </p>
            )}
          </div>
        </div>
      ))}
      <AlertDetailSheet alert={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2" aria-label="Loading forecast">
      <Skeleton className="md:col-span-2" style={{ height: 220 }} />
      <Skeleton className="md:col-span-2" style={{ height: 180 }} />
      <Skeleton style={{ height: 320 }} />
      <Skeleton style={{ height: 320 }} />
    </div>
  );
}

function SectionCard({
  title,
  className = '',
  children,
}: {
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardContent className="p-4 sm:p-5">
        <div className="nw-label">{title}</div>
        {children}
      </CardContent>
    </Card>
  );
}

interface ViewProps {
  view: View;
  place: Place;
  forecast: Forecast;
  aqi: AirQuality | null;
  alerts: WeatherAlert[] | null;
  alertsUnavailable: boolean;
  units: Units;
  theme: 'dark' | 'light';
  stale: boolean;
  loading: boolean;
  fetchedAt: number | null;
  expandedDay: number | null;
  setExpandedDay: (i: number | null) => void;
}

function Views(props: ViewProps) {
  const { view, place, forecast: f, units, theme } = props;
  const hero = <HeroCard {...props} />;
  const hourly = <HourlyCard forecast={f} units={units} />;
  const conditions = <ConditionsCard forecast={f} units={units} />;
  const daily = (
    <SectionCard title="10-day forecast">
      <DailyList
        forecast={f}
        units={units}
        expandedDay={props.expandedDay}
        setExpandedDay={props.setExpandedDay}
      />
    </SectionCard>
  );
  const radarCard = (full: boolean) => (
    <SectionCard title="Radar · past 2 hours · 3D terrain">
      <Suspense fallback={<Skeleton style={{ height: full ? 420 : 320 }} />}>
        <Radar place={place} theme={theme} timezone={f.timezone} full={full} />
      </Suspense>
    </SectionCard>
  );
  const air = <AirQualityCard aqi={props.aqi} />;
  const sun = <SunCard forecast={f} />;
  const moon = <MoonCard />;

  switch (view) {
    case 'hourly':
      return (
        <main className="grid gap-3.5">
          {hero}
          {hourly}
          {conditions}
        </main>
      );
    case 'daily':
      return (
        <main className="grid gap-3.5">
          {hero}
          {daily}
        </main>
      );
    case 'radar':
      return <main className="grid gap-3.5">{radarCard(true)}</main>;
    case 'conditions':
      return (
        <main className="grid gap-3.5">
          {hero}
          {conditions}
          <div className="grid gap-3.5 md:grid-cols-2">
            {air}
            {sun}
          </div>
        </main>
      );
    case 'air':
      return (
        <main className="grid gap-3.5">
          {hero}
          {air}
          {conditions}
        </main>
      );
    case 'sunmoon':
      return (
        <main className="grid gap-3.5">
          {hero}
          <div className="grid gap-3.5 md:grid-cols-2">
            {sun}
            {moon}
          </div>
          {daily}
        </main>
      );
    case 'alerts':
      return (
        <main className="grid gap-3.5">
          <SectionCard title={`Alerts · ${chipLabel(place)}`}>
            <AlertsBanner
              alerts={props.alerts}
              unavailable={props.alertsUnavailable}
              place={place}
              fetchedAt={props.fetchedAt}
              loading={false}
              timezone={f.timezone}
              detailed
            />
            <p className="text-[12.5px] text-muted-foreground">
              Official warnings come from the National Weather Service. Not for life-safety decisions; check{' '}
              <a href="https://www.weather.gov/" target="_blank" rel="noreferrer" className="underline">
                weather.gov
              </a>{' '}
              and follow local guidance.
            </p>
          </SectionCard>
          {hero}
        </main>
      );
    case 'history':
      return (
        <main className="grid gap-3.5">
          {hero}
          <HistoryView place={place} units={units} />
        </main>
      );
    default:
      return (
        <main className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <div className="md:col-span-2">{hero}</div>
          <div className="md:col-span-2"><AiSummaryCard place={place} /></div>
          <div className="md:col-span-2">{hourly}</div>
          <div className="md:col-span-2">{conditions}</div>
          {radarCard(false)}
          <div className="grid content-start gap-3.5">
            {air}
            {sun}
          </div>
          <div className="md:col-span-2">{daily}</div>
        </main>
      );
  }
}

function useDerived(f: Forecast, units: Units) {
  const nowIdx = currentHourIndex(f);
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
  return { nowIdx, summaryHours, summary: summarizeNext24(summaryHours, units) };
}

function HeroCard({ place, forecast: f, units, stale, loading, fetchedAt }: ViewProps) {
  const cur = f.current;
  const info = weatherCodeInfo(cur.weather_code, cur.is_day === 1);
  const today = dateLabel(f.daily.time[0]);
  const { summary } = useDerived(f, units);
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

  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-wrap justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold">
              {place.name}
              {place.admin1 ? `, ${place.admin1}` : ''}{' '}
              <span className="font-medium text-muted-foreground">
                · {today.weekday}, {today.short} · {timeLabel(cur.time)} {tzAbbr}
              </span>
              {stale && (
                <>
                  {' '}
                  <Badge variant="destructive">Stale data</Badge>
                </>
              )}
              {loading && !stale && (
                <>
                  {' '}
                  <Badge variant="secondary">Updating...</Badge>
                </>
              )}
            </div>
            <div className="text-[84px] font-[750] leading-[1.05] tracking-[-0.04em] max-md:text-[64px]">
              {formatTemp(cur.temperature_2m, units)}
            </div>
            <div className="text-[17px] font-semibold">{info.label}</div>
            <div className="mt-1 text-[13.5px] text-muted-foreground">
              Feels like {formatTemp(cur.apparent_temperature, units)} · H{' '}
              {formatTemp(f.daily.temperature_2m_max[0], units)} / L {formatTemp(f.daily.temperature_2m_min[0], units)}
              {fetchedAt ? ` · Updated ${clockInZone(fetchedAt, f.timezone)}` : ''}
            </div>
          </div>
          <div className="self-center max-md:self-start" style={{ color: 'var(--sky)' }}>
            <WeatherIcon kind={info.icon} size={110} strokeWidth={1.3} />
          </div>
        </div>
        <div className="mt-3.5 rounded-xl border bg-secondary px-3.5 py-3 text-sm">
          <b style={{ color: 'var(--sky)' }}>Next 24 hours:</b> {summary}
        </div>
      </CardContent>
    </Card>
  );
}

function HourlyCard({ forecast: f, units }: { forecast: Forecast; units: Units }) {
  const { nowIdx, summaryHours } = useDerived(f, units);
  return (
    <SectionCard title="Hourly · next 24 hours">
      <div className="hours">
        {summaryHours.map((h, k) => {
          const i = nowIdx + k;
          const hi = weatherCodeInfo(h.weatherCode, (f.hourly.is_day[i] ?? 1) === 1);
          return (
            <div key={h.time} className={`hour ${k === 0 ? 'now' : ''}`}>
              <div className="text-[11.5px] font-semibold text-muted-foreground">
                {k === 0 ? 'Now' : hourLabel(h.time)}
              </div>
              <div className="my-1.5 flex justify-center" style={{ color: 'var(--sky)' }}>
                <WeatherIcon kind={hi.icon} size={22} />
              </div>
              <div className="font-bold">{formatTemp(h.tempF, units)}</div>
              <div className="text-[11.5px] font-semibold" style={{ color: 'var(--sky)' }}>
                {h.precipProb != null ? `${Math.round(h.precipProb)}%` : '--'}
              </div>
            </div>
          );
        })}
      </div>
      <TempChart temps={summaryHours.map((h) => h.tempF)} probs={summaryHours.map((h) => h.precipProb)} />
    </SectionCard>
  );
}

function ConditionsCard({ forecast: f, units }: { forecast: Forecast; units: Units }) {
  const { nowIdx } = useDerived(f, units);
  const cur = f.current;
  const info = weatherCodeInfo(cur.weather_code, cur.is_day === 1);
  const moon = moonPhase(new Date());
  const dewPoint = f.hourly.dew_point_2m[nowIdx];
  const visibility = f.hourly.visibility[nowIdx];
  const uvNow = f.hourly.uv_index[nowIdx];
  const trend = pressureTrend(f.hourly.pressure_msl.slice(Math.max(0, nowIdx - 3), nowIdx + 1));
  const gustNext12 = Math.max(0, ...f.hourly.wind_gusts_10m.slice(nowIdx, nowIdx + 12).map((g) => g ?? 0));
  const snowToday = snowfallToInches(f.daily.snowfall_sum[0], f.dailyUnits.snowfall_sum);
  return (
    <SectionCard title="Conditions">
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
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
        <Detail
          k="Cloud cover"
          v={`${Math.round(cur.cloud_cover)}%`}
          s={cur.cloud_cover > 70 ? 'Mostly cloudy' : cur.cloud_cover > 30 ? 'Partly cloudy' : 'Mostly clear'}
        />
        <Detail k="Moon" v={moon.name} s={`${Math.round(moon.illumination * 100)}% illuminated`} />
      </div>
    </SectionCard>
  );
}

function Detail({ k, v, s }: { k: string; v: string; s: string }) {
  return (
    <div className="min-w-0 rounded-xl border bg-secondary p-3">
      <div className="text-[11px] font-bold uppercase tracking-[0.06em] text-muted-foreground">{k}</div>
      <div className="mt-1 break-words text-[19px] font-bold">{v}</div>
      <div className="text-xs text-muted-foreground">{s}</div>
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
    <SectionCard title="Air quality">
      {aqi?.usAqi == null ? (
        <p className="text-sm text-muted-foreground">Air quality data unavailable for this location right now.</p>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <div className="text-[44px] font-[750] leading-none" style={{ color: info.color }}>
              {Math.round(aqi.usAqi)}
            </div>
            <div>
              <b>{info.label}</b>
              <div className="text-[13.5px] text-muted-foreground">
                US AQI
                {aqi.pm25 != null ? ` · PM2.5 ${aqi.pm25.toFixed(1)} µg/m³` : ''}
                {aqi.ozone != null ? ` · ozone ${Math.round(aqi.ozone)} µg/m³` : ''}
                <br />
                {aqi.pollen != null ? `Pollen ${aqi.pollen.toFixed(0)} grains/m³` : 'Pollen data not available here'}
              </div>
            </div>
          </div>
          <div className="meter" aria-hidden="true">
            <i style={{ left: `${pos}%` }} />
          </div>
        </>
      )}
    </SectionCard>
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
    <SectionCard title="Sun">
      <svg viewBox="0 0 320 70" width="100%" aria-hidden="true">
        <path d="M15 62 A150 62 0 0 1 305 62" fill="none" stroke="#fbbf24" strokeWidth={2.5} strokeDasharray="5 5" />
        {isDay && <circle cx={cx} cy={cy} r={9} fill="#fbbf24" />}
        <line x1={0} y1={62} x2={320} y2={62} stroke="var(--border)" />
      </svg>
      <div className="mt-1.5 flex justify-between text-center">
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Sunrise</div>
          <div className="text-[19px] font-bold">{timeLabel(sunrise)}</div>
        </div>
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Daylight</div>
          <div className="text-[19px] font-bold">{daylightLabel(sunrise, sunset)}</div>
        </div>
        <div>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">Sunset</div>
          <div className="text-[19px] font-bold">{timeLabel(sunset)}</div>
        </div>
      </div>
      {!isDay && (
        <p className="mt-2 text-center text-[12.5px] text-muted-foreground">
          Night - next sunrise {timeLabel(sunrise)}
        </p>
      )}
    </SectionCard>
  );
}

function MoonCard() {
  const moon = moonPhase(new Date());
  const illum = Math.round(moon.illumination * 100);
  return (
    <SectionCard title="Moon">
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 64 64" width={64} height={64} aria-hidden="true">
          <circle cx={32} cy={32} r={26} fill="var(--secondary)" stroke="var(--border)" />
          <circle cx={32} cy={32} r={26} fill="#fbbf24" opacity={moon.illumination} />
          <circle cx={32 + (moon.ageDays < 14.77 ? -1 : 1) * 26 * (1 - moon.illumination)} cy={32} r={24} fill="var(--card)" opacity={0.85} />
        </svg>
        <div>
          <div className="text-[20px] font-bold">{moon.name}</div>
          <div className="text-[13.5px] text-muted-foreground">{illum}% illuminated</div>
        </div>
      </div>
    </SectionCard>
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
              onClick={() => setExpandedDay(expanded ? null : i)}
              aria-expanded={expanded}
            >
              <span className="text-sm font-semibold">
                {i === 0 ? 'Today' : label.weekday}
                <span className="block text-xs font-medium text-muted-foreground">{label.short}</span>
              </span>
              <span style={{ color: 'var(--amber)' }}>
                <WeatherIcon kind={info.icon} size={22} />
              </span>
              <span className="text-[12.5px] font-semibold" style={{ color: 'var(--sky)' }}>
                {f.daily.precipitation_probability_max[i] != null
                  ? `${Math.round(f.daily.precipitation_probability_max[i] as number)}%`
                  : '--'}
              </span>
              <span className="bar" aria-hidden="true">
                <i style={{ left: `${left}%`, width: `${width}%` }} />
              </span>
              <span className="whitespace-nowrap text-right text-sm font-bold">
                {formatTemp(lo, units)} <span className="font-medium text-muted-foreground">/</span>{' '}
                {formatTemp(hi, units)}
              </span>
              <span className="text-muted-foreground">
                <ChevronIcon open={expanded} />
              </span>
            </button>
            {expanded && (
              <div className="px-1 pb-4">
                <p className="text-sm font-semibold">
                  {info.label}
                  <span className="font-medium text-muted-foreground">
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
                          <div className="text-[11.5px] font-semibold text-muted-foreground">{hourLabel(t)}</div>
                          <div className="my-1.5 flex justify-center" style={{ color: 'var(--sky)' }}>
                            <WeatherIcon kind={hInfo.icon} size={22} />
                          </div>
                          <div className="font-bold">{formatTemp(f.hourly.temperature_2m[hi2], units)}</div>
                          <div className="text-[11.5px] font-semibold" style={{ color: 'var(--sky)' }}>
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
    <footer className="mt-6 flex flex-wrap justify-between gap-3.5 text-[12.5px] text-muted-foreground">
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
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer" className="underline">
          OpenFreeMap
        </a>{' '}
        ·{' '}
        <a href="https://mapterhorn.com/attribution" target="_blank" rel="noreferrer" className="underline">
          Mapterhorn
        </a>{' '}
        ·{' '}
        <a href="https://www.esri.com/" target="_blank" rel="noreferrer" className="underline">
          Esri
        </a>{' '}
        ·{' '}
        <a href="https://maplibre.org/" target="_blank" rel="noreferrer" className="underline">
          MapLibre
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
    <main className="prose-page rounded-xl border bg-card p-5">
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
        radar tiles to RainViewer, and map/terrain tiles to OpenFreeMap/OpenStreetMap, Mapterhorn, and Esri. Each
        provider sees your IP address and the coordinates you asked about, under their own privacy policies. We do
        not sell or share anything ourselves.
      </p>
      <h2>Historical data and AI summary</h2>
      <p>
        To show history and an AI summary, the site sends the coordinates you are viewing (rounded to a roughly
        1 km grid) and the place name to our own Worker, which stores daily weather history and cached AI
        summaries in a Cloudflare D1 database keyed by that grid cell, never by name and never tied to you.
        There are no accounts, so nothing stored can identify a person. The AI summary is generated by Cloudflare
        Workers AI from forecast facts our server fetches; no personal data is sent to the model.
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
    <main className="prose-page rounded-xl border bg-card p-5">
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
          Map data © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, basemap by{' '}
          <a href="https://openfreemap.org/">OpenFreeMap</a> and <a href="https://www.esri.com/">Esri</a>, terrain by{' '}
          <a href="https://mapterhorn.com/attribution">Mapterhorn</a>, rendered with{' '}
          <a href="https://maplibre.org/">MapLibre GL JS</a>.
        </li>
      </ul>
      <h2>Changes</h2>
      <p>These terms may change as the site grows. The date above will change when they do.</p>
    </main>
  );
}

function AiSummaryCard({ place }: { place: Place }) {
  const [summary, setSummary] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'fallback'>('loading');
  useEffect(() => {
    let cancelled = false;
    setState('loading');
    setSummary(null);
    const q = new URLSearchParams({
      lat: String(place.lat),
      lon: String(place.lon),
      name: chipLabel(place),
    });
    fetch(`/api/summary?${q}`)
      .then((r) => r.json())
      .then((data: { summary?: string | null }) => {
        if (cancelled) return;
        if (data.summary) {
          setSummary(data.summary);
          setState('ready');
        } else {
          setState('fallback');
        }
      })
      .catch(() => {
        if (!cancelled) setState('fallback');
      });
    return () => {
      cancelled = true;
    };
  }, [place]);

  if (state === 'fallback') return null; // rule-based summary in hero stands
  return (
    <SectionCard title="AI summary">
      {state === 'loading' ? (
        <Skeleton style={{ height: 44 }} />
      ) : (
        <>
          <p className="flex gap-2 text-[15px] leading-relaxed">
            <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--sky)' }} />
            <span>{summary}</span>
          </p>
          <p className="mt-2 text-[12px] text-muted-foreground">
            AI summary, can make mistakes; check NWS for warnings.
          </p>
        </>
      )}
    </SectionCard>
  );
}

interface HistoryResponse {
  location: { id: number; gridKey: string; name: string | null; timezone: string | null };
  range: { start: string; end: string; days: number };
  source: string;
  note: string;
  backfillError: string | null;
  days: Array<{
    date: string;
    tmaxF: number | null;
    tminF: number | null;
    precipIn: number | null;
    snowfallIn: number | null;
  }>;
  stats: {
    recordHigh: { date: string; value: number } | null;
    recordLow: { date: string; value: number } | null;
    avgHighF: number | null;
    avgLowF: number | null;
    totalPrecipIn: number;
    totalSnowIn: number;
    wetDays: number;
  };
}

function HistoryView({ place, units }: { place: Place; units: Units }) {
  const [rangeDays, setRangeDays] = useState(90);
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const q = new URLSearchParams({
      lat: String(place.lat),
      lon: String(place.lon),
      name: chipLabel(place),
      days: String(rangeDays),
    });
    fetch(`/api/history?${q}`)
      .then(async (r) => {
        const body = (await r.json()) as HistoryResponse & { error?: string };
        if (!r.ok) throw new Error(body.error ?? `history ${r.status}`);
        return body;
      })
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'History unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [place, rangeDays]);

  return (
    <SectionCard title={`History · ${chipLabel(place)}`}>
      <div className="mb-3 flex items-center gap-2">
        {[30, 90].map((d) => (
          <Button
            key={d}
            size="sm"
            variant={rangeDays === d ? 'default' : 'outline'}
            onClick={() => setRangeDays(d)}
            aria-pressed={rangeDays === d}
          >
            Last {d} days
          </Button>
        ))}
        {data && (
          <span className="text-xs text-muted-foreground">
            {data.range.start} to {data.range.end}
            {data.location.timezone ? ` · ${data.location.timezone}` : ''}
          </span>
        )}
      </div>
      {error && (
        <p className="text-sm text-muted-foreground">
          History unavailable right now ({error}). The forecast views are unaffected.
        </p>
      )}
      {!data && !error && <Skeleton style={{ height: 260 }} />}
      {data && data.days.length === 0 && (
        <p className="text-sm text-muted-foreground">No historical data stored for this location yet.</p>
      )}
      {data && data.days.length > 0 && (
        <>
          <HistoryChart days={data.days} />
          <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Detail
              k="Record high"
              v={data.stats.recordHigh ? formatTemp(data.stats.recordHigh.value, units) : '--'}
              s={data.stats.recordHigh?.date ?? ''}
            />
            <Detail
              k="Record low"
              v={data.stats.recordLow ? formatTemp(data.stats.recordLow.value, units) : '--'}
              s={data.stats.recordLow?.date ?? ''}
            />
            <Detail
              k="Average high / low"
              v={`${formatTemp(data.stats.avgHighF, units)} / ${formatTemp(data.stats.avgLowF, units)}`}
              s={`over ${data.days.length} days`}
            />
            <Detail
              k="Precipitation"
              v={formatPrecip(data.stats.totalPrecipIn, units)}
              s={`snow ${formatPrecip(data.stats.totalSnowIn, units)} · ${data.stats.wetDays} wet days`}
            />
          </div>
          <p className="mt-3 text-[12px] text-muted-foreground">
            {data.source}. {data.note} Stored in D1 keyed by this location's coordinate grid cell (
            {data.location.gridKey}), never by name.
          </p>
        </>
      )}
    </SectionCard>
  );
}

function HistoryChart({ days }: { days: HistoryResponse['days'] }) {
  const W = 720;
  const H = 200;
  const temps = days.flatMap((d) => [d.tmaxF, d.tminF]).filter((v): v is number => v != null);
  if (temps.length < 2) return null;
  const min = Math.min(...temps);
  const max = Math.max(...temps);
  const span = Math.max(1, max - min);
  const maxPrecip = Math.max(0.1, ...days.map((d) => d.precipIn ?? 0));
  const x = (i: number) => 24 + (i / Math.max(1, days.length - 1)) * (W - 48);
  const y = (v: number) => 16 + (1 - (v - min) / span) * 130;
  const line = (key: 'tmaxF' | 'tminF') =>
    days
      .map((d, i) => (d[key] != null ? `${x(i).toFixed(1)},${y(d[key] as number).toFixed(1)}` : null))
      .filter(Boolean)
      .join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Historical temperature range and precipitation chart">
      {days.map((d, i) => {
        const p = d.precipIn ?? 0;
        if (p <= 0) return null;
        const h = (p / maxPrecip) * 36;
        return (
          <rect key={d.date} x={x(i) - 2} y={H - 18 - h} width={4} height={h} fill="#38bdf8" opacity={0.45} rx={1} />
        );
      })}
      <polyline points={line('tmaxF')} fill="none" stroke="#fbbf24" strokeWidth={2} strokeLinejoin="round" />
      <polyline points={line('tminF')} fill="none" stroke="#38bdf8" strokeWidth={2} strokeLinejoin="round" />
      <text x={24} y={12} fontSize={11} fill="var(--muted-foreground)">
        High {Math.round(max)}°F
      </text>
      <text x={24} y={H - 4} fontSize={11} fill="var(--muted-foreground)">
        {days[0].date}
      </text>
      <text x={W - 24} y={H - 4} fontSize={11} textAnchor="end" fill="var(--muted-foreground)">
        {days[days.length - 1].date} · low {Math.round(min)}°F · bars = precip
      </text>
    </svg>
  );
}
