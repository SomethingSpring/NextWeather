// NextWeather main site: shadcn dashboard-01 layout (collapsible sidebar,
// SidebarInset, header with trigger + search) with selectable data views.
// 3D radar (MapLibre) is lazy-loaded so it stays out of the initial bundle.
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  ChartArea,
  ChevronDown,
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
  fetchAlertSummary,
  fetchAlerts,
  fetchFavoriteTemps,
  fetchForecast,
  reverseGeocode,
  roundedCoords,
  searchPlaces,
  type AirQuality,
  type Forecast,
  type Place,
  type AlertsSource,
  type WeatherAlert,
} from './lib/api';
import {
  aqiInfo,
  dateLabel,
  longDateLabel,
  daylightLabel,
  formatPrecip,
  formatPressure,
  formatTemp,
  formatVisibility,
  formatWind,
  hourLabel,
  moonLitPath,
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
import type { PollenDay } from './lib/pollen';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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
const HistoryChart = lazy(() => import('./components/HistoryChart'));
const HourlyChart = lazy(() => import('./components/HourlyChart'));
const AqiChart = lazy(() => import('./components/AqiChart'));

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

function load<T>(key: string, fallback: T, validate?: (value: unknown) => value is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    // Stored values are untrusted (older builds, manual edits, partial
    // writes): a malformed shape must fall back, never white-screen.
    if (validate && !validate(parsed)) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

function isPlace(value: unknown): value is Place {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.name === 'string' &&
    p.name.length > 0 &&
    typeof p.lat === 'number' &&
    Number.isFinite(p.lat) &&
    Math.abs(p.lat) <= 90 &&
    typeof p.lon === 'number' &&
    Number.isFinite(p.lon) &&
    Math.abs(p.lon) <= 180 &&
    (p.admin1 === undefined || typeof p.admin1 === 'string') &&
    (p.country === undefined || typeof p.country === 'string')
  );
}

function isPlaceList(value: unknown): value is Place[] {
  return Array.isArray(value) && value.length <= 50 && value.every(isPlace);
}

function isUnits(value: unknown): value is Units {
  return value === 'imperial' || value === 'metric';
}

function isThemePref(value: unknown): value is ThemePref {
  return value === 'dark' || value === 'light' || value === 'system';
}

function isCachedBundle(value: unknown): value is CachedBundle {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  const f = b.forecast as Record<string, unknown> | null;
  if (!f || typeof f !== 'object') return false;
  const hourly = f.hourly as Record<string, unknown> | null;
  const daily = f.daily as Record<string, unknown> | null;
  return (
    typeof b.fetchedAt === 'number' &&
    typeof f.timezone === 'string' &&
    !!f.current &&
    typeof f.current === 'object' &&
    !!hourly &&
    Array.isArray(hourly.time) &&
    !!daily &&
    Array.isArray(daily.time) &&
    (b.aqi === null || (typeof b.aqi === 'object' && b.aqi !== null)) &&
    (b.alerts === null || Array.isArray(b.alerts))
  );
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
  alertsSource?: AlertsSource;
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
  const [place, setPlaceState] = useState<Place>(() => load('nw:location', SEED_FAVORITES[0], isPlace));
  const [locationChosen, setLocationChosen] = useState(hasSavedLocation);
  const chosenRef = useRef(hasSavedLocation);
  const setPlace = useCallback((p: Place) => {
    chosenRef.current = true;
    setLocationChosen(true);
    setPlaceState(p);
  }, []);
  const [favorites, setFavorites] = useState<Place[]>(() => load('nw:favorites', SEED_FAVORITES, isPlaceList));
  const [units, setUnits] = useState<Units>(() => load('nw:units', 'imperial', isUnits));
  const [themePref, setThemePref] = useState<ThemePref>(() => load('nw:theme', 'dark', isThemePref));
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true,
  );
  const [route, setRoute] = useState(window.location.pathname);
  const [view, setViewState] = useState<View>(viewFromHash);

  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [aqi, setAqi] = useState<AirQuality | null>(null);
  const [alerts, setAlerts] = useState<WeatherAlert[] | null>(null);
  const [alertsUnavailable, setAlertsUnavailable] = useState(false);
  const [alertsSource, setAlertsSource] = useState<AlertsSource>('nws');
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
    const cached = load<CachedBundle | null>(cacheKey, null, (v): v is CachedBundle | null => v === null || isCachedBundle(v));
    if (cached) {
      setForecast(cached.forecast);
      setAqi(cached.aqi);
      setAlerts(cached.alerts);
      if (cached.alertsSource) setAlertsSource(cached.alertsSource);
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
      // A failed AQI/alerts fetch must not erase the cached values.
      const nextAqi = aq.status === 'fulfilled' ? aq.value : (cached?.aqi ?? null);
      const nextAlerts = al.status === 'fulfilled' ? al.value.alerts : (cached?.alerts ?? null);
      const nextSource: AlertsSource =
        al.status === 'fulfilled' ? al.value.source : (cached?.alertsSource ?? 'nws');
      setForecast(fc.value);
      setAqi(nextAqi);
      setAlerts(nextAlerts);
      setAlertsUnavailable(al.status === 'rejected' && !cached?.alerts);
      setAlertsSource(nextSource);
      setFetchedAt(now);
      setStale(false);
      setError(null);
      save(cacheKey, { fetchedAt: now, forecast: fc.value, aqi: nextAqi, alerts: nextAlerts, alertsSource: nextSource } satisfies CachedBundle);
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
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadData(placeRef.current);
    }, 15 * 60 * 1000);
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
            <h1 className="truncate text-sm font-semibold leading-tight">
              {isLegal ? (route === '/privacy' ? 'Privacy' : 'Terms') : chipLabel(place)}
            </h1>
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
                  source={alertsSource}
                  place={place}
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
                  alertsSource={alertsSource}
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropPos, setDropPos] = useState<{ top: number; left: number; width: number } | null>(
    null,
  );

  // Dropdown is portaled to <body> with fixed positioning so it can be
  // wider than the sidebar instead of clipping at its edge.
  useLayoutEffect(() => {
    if (!open || results.length === 0) {
      setDropPos(null);
      return;
    }
    const place = () => {
      const el = inputRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(Math.max(340, rect.width), window.innerWidth - 16);
      const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
      setDropPos({ top: rect.bottom + 6, left, width });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, results.length]);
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
            ref={inputRef}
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
            role="combobox"
            aria-expanded={open && results.length > 0}
            aria-controls="nw-search-results"
            aria-activedescendant={open && results[active] ? `nw-search-option-${results[active].id}` : undefined}
            aria-autocomplete="list"
            aria-label="Search city or ZIP"
            className="h-9 w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          />
          {open &&
            results.length > 0 &&
            dropPos &&
            createPortal(
              <div
                id="nw-search-results"
                className="search-results"
                role="listbox"
                aria-label="Search results"
                style={{ top: dropPos.top, left: dropPos.left, width: dropPos.width }}
              >
                {results.map((r, i) => (
                  <button
                    key={r.id}
                    id={`nw-search-option-${r.id}`}
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    className={i === active ? 'active' : ''}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => choose(r)}
                  >
                    <span className="name">{r.name}</span>
                    <span className="where">
                      {[r.admin1, r.country].filter(Boolean).join(', ')}
                    </span>
                  </button>
                ))}
              </div>,
              document.body,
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
  source = 'nws',
  place,
  onClose,
  fullTextState,
}: {
  alert: ParsedAlert | null;
  source?: AlertsSource;
  place: Place;
  onClose: () => void;
  /** National shape click: slim alert shown while full text loads. */
  fullTextState?: 'loading' | 'ready' | 'error';
}) {
  const [showRaw, setShowRaw] = useState(false);
  // Keyed by alert id so a previous alert's summary can never render
  // for a newly selected alert, even for one frame before effects run.
  const [aiState, setAiState] = useState<{ id: string; summary: string | null; loading: boolean } | null>(null);
  // null = auto: collapsed while the AI summary loads/is shown, expanded
  // if it fails so parsed safety detail is never hidden without a summary.
  const [detailsOpen, setDetailsOpen] = useState<boolean | null>(null);
  const alertId = alert?.id;
  const aiSummary = aiState && aiState.id === alertId ? aiState.summary : null;
  const aiLoading = Boolean(alertId) && (!aiState || aiState.id !== alertId || aiState.loading);
  useEffect(() => {
    setDetailsOpen(null);
    setShowRaw(false);
    if (!alertId) return;
    const ctrl = new AbortController();
    setAiState({ id: alertId, summary: null, loading: true });
    fetchAlertSummary(alertId, source, place, ctrl.signal)
      .then((s) => {
        if (!ctrl.signal.aborted) setAiState({ id: alertId, summary: s, loading: false });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setAiState({ id: alertId, summary: null, loading: false });
      });
    return () => ctrl.abort();
    // place/source are stable for a given alert list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertId]);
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
              {fullTextState === 'loading' && (
                <div aria-label="Loading full alert text" aria-busy="true" className="space-y-2">
                  <Skeleton className="bg-foreground/15" style={{ height: 14, width: '92%' }} />
                  <Skeleton className="bg-foreground/15" style={{ height: 14, width: '78%' }} />
                  <Skeleton className="bg-foreground/15" style={{ height: 14, width: '55%' }} />
                </div>
              )}
              {fullTextState === 'error' && (
                <p role="status" className="rounded-lg border border-border bg-muted/40 p-3 text-[12.5px]">
                  Full alert text could not be loaded. Showing the summary
                  information available; check weather.gov for official wording.
                </p>
              )}
              {(aiLoading || aiSummary) && (
                <div className="rounded-lg border border-border bg-muted/40 p-3" style={{ minHeight: 76 }}>
                  {aiLoading && !aiSummary ? (
                    <div className="flex gap-2" aria-label="Loading AI summary" aria-busy="true">
                      <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--sky)' }} />
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="bg-foreground/15" style={{ height: 14, width: '92%' }} />
                        <Skeleton className="bg-foreground/15" style={{ height: 14, width: '78%' }} />
                        <Skeleton className="bg-foreground/15" style={{ height: 14, width: '55%' }} />
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="flex gap-2">
                        <Sparkles
                          className="mt-0.5 size-4 shrink-0"
                          style={{ color: 'var(--sky)' }}
                        />
                        <span>{aiSummary}</span>
                      </p>
                      <p className="mt-1.5 pl-6 text-[11.5px] text-muted-foreground">
                        AI summary, can make mistakes; check{' '}
                        {source === 'metoffice' ? 'the Met Office' : 'NWS'} for official wording.
                      </p>
                    </>
                  )}
                </div>
              )}
              {alert.facts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {alert.facts.map((fact) => (
                    <Badge key={fact} variant="secondary">
                      {fact}
                    </Badge>
                  ))}
                </div>
              )}
              {alert.instruction && (
                <div className="rounded-lg border border-border bg-muted/40 p-3">
                  <div className="nw-label" style={{ marginBottom: 4 }}>
                    What to do
                  </div>
                  <p>{alert.instruction}</p>
                </div>
              )}
              <Collapsible
                open={detailsOpen ?? (aiLoading || aiSummary ? false : true)}
                onOpenChange={setDetailsOpen}
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-border px-3 py-2 text-left"
                    aria-label="Toggle alert details"
                  >
                    <span className="nw-label">Details</span>
                    <ChevronDown
                      className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                        (detailsOpen ?? (aiLoading || aiSummary ? false : true)) ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 pt-4">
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
                  <button
                    type="button"
                    className="text-[12.5px] underline"
                    onClick={() => setShowRaw((v) => !v)}
                  >
                    {showRaw
                      ? `Hide full ${source === 'metoffice' ? 'Met Office' : 'NWS'} text`
                      : `Full ${source === 'metoffice' ? 'Met Office' : 'NWS'} text`}
                  </button>
                  {showRaw && (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-border p-3 text-[11.5px] text-muted-foreground">
                      {[alert.raw.headline, alert.raw.description, alert.raw.instruction]
                        .filter(Boolean)
                        .join('\n\n')}
                    </pre>
                  )}
                </CollapsibleContent>
              </Collapsible>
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

/** AI summaries for the visible alerts, max 3 requests in flight.
 *  Requests dedupe in fetchAlertSummary, so banner/Alerts/detail share. */
function useAlertSummaries(alerts: ParsedAlert[], source: AlertsSource, place: Place) {
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [resolved, setResolved] = useState<ReadonlySet<string>>(new Set());
  const ids = alerts.map((a) => a.id).join('|');
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    const queue = ids.split('|');
    let active = 0;
    const pump = () => {
      while (!cancelled && active < 3 && queue.length > 0) {
        const alertId = queue.shift()!;
        active += 1;
        fetchAlertSummary(alertId, source, place)
          .then((s) => {
            if (!cancelled && s) setSummaries((prev) => ({ ...prev, [alertId]: s }));
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) {
              setResolved((prev) => {
                if (prev.has(alertId)) return prev;
                const next = new Set(prev);
                next.add(alertId);
                return next;
              });
            }
            active -= 1;
            pump();
          });
      }
    };
    pump();
    return () => {
      cancelled = true;
    };
    // place/source are stable for a given alert list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  // Pending is derived during render: a newly switched-to location's
  // alert ids are unresolved immediately, so taglines show a skeleton
  // instead of any previous location's text.
  const pending = new Set(alerts.filter((a) => !summaries[a.id] && !resolved.has(a.id)).map((a) => a.id));
  return { summaries, pending };
}

function AlertsBanner({
  alerts,
  unavailable,
  source = 'nws',
  place,
  loading,
  timezone,
  detailed = false,
}: {
  alerts: WeatherAlert[] | null;
  unavailable: boolean;
  source?: AlertsSource;
  place: Place;
  loading: boolean;
  timezone?: string;
  detailed?: boolean;
}) {
  const [selected, setSelected] = useState<ParsedAlert | null>(null);
  const parsed = useMemo(
    () => (alerts ? parseAlerts(alerts, timezone) : []),
    [alerts, timezone],
  );
  const { summaries: aiSummaries, pending: aiPending } = useAlertSummaries(parsed, source, place);
  if (loading) return <Skeleton style={{ height: 44, marginBottom: 14 }} />;

  if (unavailable || alerts === null) {
    return (
      <div className="alert sev-unknown" role="status">
        <AlertIcon />
        <span>
          <b>Alerts unavailable</b> for {place.name} right now.{' '}
          {source === 'metoffice'
            ? 'Check metoffice.gov.uk for official warnings.'
            : 'National Weather Service alerts cover the US only; check weather.gov for official warnings.'}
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
          {source === 'none' ? (
            <>
              <b>Alerts not available</b> for {place.name}. NextWeather covers US (National Weather Service) and UK
              (Met Office) warnings.
            </>
          ) : (
            <>
              <b>No active alerts</b> for {place.name} ({source === 'metoffice' ? 'Met Office' : 'National Weather Service'}).
            </>
          )}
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
              {aiSummaries[a.id] ? (
                <span className="mt-0.5 line-clamp-3 block text-[12.5px]">
                  <Sparkles
                    className="mr-1 inline size-3.5 align-[-2px]"
                    style={{ color: 'var(--sky)' }}
                    aria-label="AI summary"
                  />
                  {aiSummaries[a.id]}
                </span>
              ) : aiPending.has(a.id) ? (
                <span className="mt-1 flex gap-1.5" aria-label="Loading AI summary" aria-busy="true">
                  <Sparkles className="mt-0.5 size-3.5 shrink-0" style={{ color: 'var(--sky)' }} />
                  <span className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="bg-foreground/15" style={{ height: 12, width: '94%' }} />
                    <Skeleton className="bg-foreground/15" style={{ height: 12, width: '72%' }} />
                  </span>
                </span>
              ) : (
                a.whatLine && (
                  <span className="mt-0.5 line-clamp-2 block text-[12.5px]">{a.whatLine}</span>
                )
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
      <AlertDetailSheet
        alert={selected}
        source={source}
        place={place}
        onClose={() => setSelected(null)}
      />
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
        <h2 className="nw-label">{title}</h2>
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
  alertsSource: AlertsSource;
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
  // Radar alert polygons open the same detail sheet as the Alerts view.
  const [radarAlertId, setRadarAlertId] = useState<string | null>(null);
  const [radarAlertObj, setRadarAlertObj] = useState<WeatherAlert | null>(null);
  const [nationalAlert, setNationalAlert] = useState<{
    alert: WeatherAlert;
    source: 'nws' | 'metoffice';
    state?: 'loading' | 'ready' | 'error';
  } | null>(null);
  const radarParsed = useMemo(
    () => (props.alerts ? parseAlerts(props.alerts, f.timezone) : []),
    [props.alerts, f.timezone],
  );
  const radarSelected =
    radarParsed.find((a) => a.id === radarAlertId) ??
    (radarAlertObj ? parseAlerts([radarAlertObj], f.timezone)[0] ?? null : null);
  const nationalParsed = useMemo(
    () => (nationalAlert ? parseAlerts([nationalAlert.alert], f.timezone)[0] ?? null : null),
    [nationalAlert, f.timezone],
  );
  const radarCard = (full: boolean) => (
    <SectionCard title="Radar · past 2 hours + 1 hour forecast · 3D terrain">
      <Suspense fallback={<Skeleton style={{ height: full ? 420 : 320 }} />}>
        <Radar
          place={place}
          theme={theme}
          timezone={f.timezone}
          full={full}
          alerts={props.alerts}
          selectedAlertId={nationalAlert?.alert.id ?? radarAlertId}
          onAlertSelect={(alert) => {
            setNationalAlert(null);
            setRadarAlertId(alert.id);
            setRadarAlertObj(alert);
          }}
          onNationalAlertSelect={(alert, source, state) => {
            setRadarAlertId(null);
            setRadarAlertObj(null);
            // Ignore a late full-text result if the sheet was closed
            // or another alert was opened meanwhile.
            setNationalAlert((prev) =>
              state !== 'loading' && prev?.alert.id !== alert.id
                ? prev
                : { alert, source, state },
            );
          }}
        />
      </Suspense>
      <AlertDetailSheet
        alert={nationalParsed ?? radarSelected}
        source={nationalAlert?.source ?? props.alertsSource}
        place={place}
        fullTextState={nationalAlert?.state}
        onClose={() => {
          setRadarAlertId(null);
          setRadarAlertObj(null);
          setNationalAlert(null);
        }}
      />
    </SectionCard>
  );
  const air = <AirQualityCard aqi={props.aqi} />;
  const pollenData = usePollen(place, view === 'air');
  const pollenVisible =
    (pollenData?.available === true && (pollenData.days?.length ?? 0) > 0) ||
    (props.aqi?.pollenSpecies?.length ?? 0) > 0;
  const pollen = pollenVisible ? <PollenCard data={pollenData} aqi={props.aqi} /> : null;
  const sun = <SunCard forecast={f} />;
  const moon = <MoonCard forecast={f} />;

  switch (view) {
    case 'hourly':
      return (
        <div className="grid gap-3.5">
          {hero}
          {hourly}
          {conditions}
        </div>
      );
    case 'daily':
      return (
        <div className="grid gap-3.5">
          {hero}
          {daily}
        </div>
      );
    case 'radar':
      return <div className="grid gap-3.5">{radarCard(true)}</div>;
    case 'conditions':
      return (
        <div className="grid gap-3.5">
          {hero}
          {conditions}
          <div className="grid gap-3.5 md:grid-cols-2">
            {air}
            {sun}
          </div>
        </div>
      );
    case 'air':
      return (
        <div className="grid gap-3.5">
          {hero}
          <div className={pollenVisible ? 'grid gap-3.5 md:grid-cols-2' : 'grid gap-3.5'}>
            {air}
            {pollen}
          </div>
          {props.aqi && props.aqi.hourlyAqi.length > 1 && (
            <SectionCard title="US AQI · next 24 hours">
              <Suspense fallback={<Skeleton style={{ height: 180 }} />}>
                <AqiChart
                  points={props.aqi.hourlyAqi.map((p, i) => ({
                    label: i === 0 ? 'Now' : hourLabel(p.time),
                    aqi: p.aqi,
                  }))}
                />
              </Suspense>
            </SectionCard>
          )}
          {conditions}
        </div>
      );
    case 'sunmoon':
      return (
        <div className="grid gap-3.5">
          {hero}
          <div className="grid gap-3.5 md:grid-cols-2">
            {sun}
            {moon}
          </div>
          {daily}
        </div>
      );
    case 'alerts':
      return (
        <div className="grid gap-3.5">
          <SectionCard title={`Alerts · ${chipLabel(place)}`}>
            <AlertsBanner
              alerts={props.alerts}
              unavailable={props.alertsUnavailable}
              source={props.alertsSource}
              place={place}
              loading={false}
              timezone={f.timezone}
              detailed
            />
            <p className="text-[12.5px] text-muted-foreground">
              {props.alertsSource === 'metoffice' ? (
                <>
                  Official warnings come from the Met Office (Crown copyright) for the warning area covering this
                  location. Not for life-safety
                  decisions; check{' '}
                  <a href="https://www.metoffice.gov.uk/weather/warnings-and-advice/uk-warnings" target="_blank" rel="noreferrer" className="underline">
                    metoffice.gov.uk
                  </a>{' '}
                  and follow local guidance.
                </>
              ) : (
                <>
                  Official warnings come from the National Weather Service. Not for life-safety decisions; check{' '}
                  <a href="https://www.weather.gov/" target="_blank" rel="noreferrer" className="underline">
                    weather.gov
                  </a>{' '}
                  and follow local guidance.
                </>
              )}
            </p>
          </SectionCard>
          {hero}
        </div>
      );
    case 'history':
      return (
        <div className="grid gap-3.5">
          {hero}
          <HistoryView place={place} units={units} />
        </div>
      );
    default:
      return (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <div className="md:col-span-2">{hero}</div>
          <div className="md:col-span-2">{hourly}</div>
          <div className="md:col-span-2">{conditions}</div>
          {radarCard(false)}
          <div className="grid content-start gap-3.5">
            {air}
            {sun}
          </div>
          <div className="md:col-span-2">{daily}</div>
        </div>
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
  const { summary: aiSummary, loading: aiLoading } = useAiSummary(place);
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
        <div
          className="mt-3.5 flex gap-2 rounded-xl border bg-secondary px-3.5 py-3 text-sm"
          style={{ minHeight: 78 }}
          aria-busy={aiLoading}
        >
          <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: 'var(--sky)' }} />
          <div className="min-w-0 flex-1">
            <b style={{ color: 'var(--sky)' }}>Next 24 hours:</b>{' '}
            {aiLoading ? (
              <span className="mt-1 block space-y-2" aria-label="Loading AI summary">
                <Skeleton className="bg-foreground/15" style={{ height: 14, width: '96%' }} />
                <Skeleton className="bg-foreground/15" style={{ height: 14, width: '64%' }} />
              </span>
            ) : (
              <>
                {aiSummary ?? summary}
                {aiSummary && (
                  <div className="mt-1 text-[12px] text-muted-foreground">
                    AI summary, can make mistakes; check NWS for warnings.
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function HourlyCard({ forecast: f, units }: { forecast: Forecast; units: Units }) {
  const { nowIdx, summaryHours } = useDerived(f, units);
  return (
    <SectionCard title="Hourly · next 24 hours">
      <Suspense fallback={<Skeleton style={{ height: 260 }} />}>
        <HourlyChart
          units={units}
          hours={summaryHours.map((h, k) => ({
            time: h.time,
            label: k === 0 ? 'Now' : hourLabel(h.time),
            tempF: h.tempF,
            feelsF: f.hourly.apparent_temperature[nowIdx + k],
            precipProb: h.precipProb,
            weatherCode: h.weatherCode,
            isDay: (f.hourly.is_day[nowIdx + k] ?? 1) === 1,
          }))}
        />
      </Suspense>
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

function AirQualityCard({ aqi }: { aqi: AirQuality | null }) {
  const info = aqiInfo(aqi?.usAqi);
  const pos = aqi?.usAqi != null ? Math.min(100, (aqi.usAqi / 300) * 100) : 0;
  const extras: Array<{ k: string; v: string }> = [];
  if (aqi?.dust != null) extras.push({ k: 'Dust', v: `${aqi.dust.toFixed(1)} µg/m³` });
  if (aqi?.aerosolOpticalDepth != null)
    extras.push({ k: 'Aerosol optical depth', v: aqi.aerosolOpticalDepth.toFixed(2) });
  if (aqi?.uvIndex != null) extras.push({ k: 'UV index', v: `${aqi.uvIndex.toFixed(1)} · ${uvLabel(aqi.uvIndex)}` });
  if (aqi?.ammonia != null) extras.push({ k: 'Ammonia (NH₃)', v: `${aqi.ammonia.toFixed(1)} µg/m³` });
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
                {aqi.europeanAqi != null ? ` · European AQI ${Math.round(aqi.europeanAqi)}` : ''}
              </div>
            </div>
          </div>
          <div className="meter" aria-hidden="true">
            <i style={{ left: `${pos}%` }} />
          </div>
          {aqi.pollutants.length > 0 && (
            <div className="mt-3 grid gap-2">
              {aqi.pollutants.map((p) => {
                const pInfo = aqiInfo(p.aqi);
                return (
                  <div key={p.key} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-[13px]">
                    <span className="font-semibold">{p.label}</span>
                    <span className="text-muted-foreground">
                      {p.concentration != null ? `${p.concentration.toFixed(p.concentration < 10 ? 1 : 0)} µg/m³` : ''}
                      {p.aqi != null ? (
                        <>
                          {' · AQI '}
                          <b style={{ color: pInfo.color }}>{Math.round(p.aqi)}</b>
                        </>
                      ) : null}
                    </span>
                    <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden="true">
                      <span
                        className="block h-full rounded-full"
                        style={{
                          width: `${Math.min(100, ((p.aqi ?? 0) / 300) * 100)}%`,
                          background: pInfo.color,
                        }}
                      />
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {extras.length > 0 && (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              {extras.map((e) => (
                <Detail key={e.k} k={e.k} v={e.v} s="" />
              ))}
            </div>
          )}
          <p className="mt-2 text-[12px] text-muted-foreground">Source: Open-Meteo CAMS</p>
        </>
      )}
    </SectionCard>
  );
}

interface PollenResponse {
  available: boolean;
  reason?: string;
  source?: string;
  days?: PollenDay[];
  topSpecies?: Array<{ name: string; risk: string; countMean: number | null }>;
}

function riskColor(risk: string): string {
  switch (risk.toLowerCase()) {
    case 'very high':
      return '#ef4444';
    case 'high':
      return '#f97316';
    case 'moderate':
      return '#f59e0b';
    case 'low':
      return '#22c55e';
    default:
      return 'var(--muted-foreground)';
  }
}

function RiskChip({ label, risk }: { label: string; risk: string }) {
  const color = riskColor(risk);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] font-semibold"
      style={{ borderColor: color, color }}
    >
      <span className="h-2 w-2 rounded-full" style={{ background: color }} aria-hidden="true" />
      {label}: {risk}
    </span>
  );
}

function usePollen(place: Place, enabled: boolean): PollenResponse | null {
  const [data, setData] = useState<PollenResponse | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setData(null);
    const rounded = roundedCoords(place);
    const q = new URLSearchParams({ lat: rounded.lat, lon: rounded.lon, name: chipLabel(place) });
    fetch(`/api/pollen?${q}`)
      .then((r) => r.json() as Promise<PollenResponse>)
      .then((body) => {
        if (!cancelled) setData(body);
      })
      .catch(() => {
        if (!cancelled) setData({ available: false, reason: 'upstream' });
      });
    return () => {
      cancelled = true;
    };
  }, [place, enabled]);
  return data;
}

/** Renders only with real data: TWC categories, or CAMS species (Europe).
 *  No pending/unavailable state; the card is hidden entirely otherwise. */
function PollenCard({ data, aqi }: { data: PollenResponse | null; aqi: AirQuality | null }) {
  const hasTwc = data?.available === true && !!data.days && data.days.length > 0;
  const species = aqi?.pollenSpecies ?? [];
  if (!hasTwc && species.length === 0) return null;
  return (
    <SectionCard title="Pollen">
      {hasTwc && data?.days && (
        <>
          <div className="flex flex-wrap gap-2">
            <RiskChip label="Tree" risk={data.days[0].tree.risk} />
            <RiskChip label="Grass" risk={data.days[0].grass.risk} />
            <RiskChip label="Weed" risk={data.days[0].weed.risk} />
          </div>
          {data.topSpecies && data.topSpecies.length > 0 && (
            <p className="mt-2 text-[12.5px] text-muted-foreground">
              Top species today: {data.topSpecies.map((s) => `${s.name} (${s.risk.toLowerCase()})`).join(', ')}
            </p>
          )}
          <div className="mt-3 grid gap-1.5">
            {data.days.map((d, i) => (
              <div key={d.date} className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-semibold">{i === 0 ? 'Today' : d.dayOfWeek.slice(0, 3)}</span>
                <span className="text-muted-foreground">
                  Tree {d.tree.risk.toLowerCase()} · Grass {d.grass.risk.toLowerCase()} · Weed{' '}
                  {d.weed.risk.toLowerCase()}
                </span>
                <RiskChip label="Total" risk={d.total.risk} />
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">Source: The Weather Company</p>
        </>
      )}
      {!hasTwc && species.length > 0 && (
        <>
          <div className="grid gap-1.5">
            {species.map((s) => (
              <div key={s.name} className="flex items-center justify-between text-[13px]">
                <span className="font-semibold">{s.name}</span>
                <span className="text-muted-foreground">{s.value.toFixed(s.value < 10 ? 1 : 0)} grains/m³</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">Source: Open-Meteo CAMS (Europe)</p>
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

function MoonCard({ forecast: f }: { forecast: Forecast }) {
  const moon = moonPhase(new Date());
  const illum = Math.round(moon.illumination * 100);
  const moonrise = f.daily.moonrise?.[0] ?? null;
  const moonset = f.daily.moonset?.[0] ?? null;
  const longDate = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  return (
    <SectionCard title="Moon">
      <div className="flex items-center gap-4">
        <svg viewBox="0 0 96 96" width={96} height={96} role="img" aria-label={`${moon.name}, ${illum}% illuminated`}>
          <defs>
            <radialGradient id="nwMoonLit" cx="38%" cy="34%" r="80%">
              <stop offset="0%" stopColor="#fef9c3" />
              <stop offset="70%" stopColor="#fde68a" />
              <stop offset="100%" stopColor="#f59e0b" />
            </radialGradient>
            <clipPath id="nwMoonClip">
              <path d={moonLitPath(48, 48, 40, moon.fraction)} />
            </clipPath>
          </defs>
          <circle cx={48} cy={48} r={40} fill="var(--secondary)" stroke="var(--border)" />
          <path d={moonLitPath(48, 48, 40, moon.fraction)} fill="url(#nwMoonLit)" />
          <g clipPath="url(#nwMoonClip)" fill="#d97706" opacity={0.18}>
            <circle cx={36} cy={34} r={7} />
            <circle cx={58} cy={52} r={9} />
            <circle cx={42} cy={64} r={5} />
            <circle cx={64} cy={30} r={4} />
          </g>
          <circle cx={48} cy={48} r={40} fill="none" stroke="var(--border)" />
        </svg>
        <div className="min-w-0">
          <div className="text-[20px] font-bold">{moon.name}</div>
          <div className="text-[13.5px] text-muted-foreground">
            {illum}% illuminated · {moon.waxing ? 'Waxing' : 'Waning'}
          </div>
          <div className="text-[13.5px] text-muted-foreground">
            Moon age {moon.ageDays.toFixed(1)} days
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <Detail k="Moonrise" v={moonrise ? timeLabel(moonrise) : '--'} s={moonrise ? 'today' : 'no moonrise today'} />
        <Detail k="Moonset" v={moonset ? timeLabel(moonset) : '--'} s={moonset ? 'today' : 'no moonset today'} />
        <Detail k="Next full moon" v={longDate(moon.nextFullMoon)} s="approximate" />
        <Detail k="Next new moon" v={longDate(moon.nextNewMoon)} s="approximate" />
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
                  <Suspense fallback={<Skeleton style={{ height: 260 }} />}>
                    <HourlyChart
                      units={units}
                      hours={dayHours.map(({ t, i: hi2 }) => ({
                        time: t,
                        label: hourLabel(t),
                        tempF: f.hourly.temperature_2m[hi2],
                        feelsF: f.hourly.apparent_temperature[hi2],
                        precipProb: f.hourly.precipitation_probability[hi2],
                        weatherCode: f.hourly.weather_code[hi2],
                        isDay: (f.hourly.is_day[hi2] ?? 1) === 1,
                      }))}
                    />
                  </Suspense>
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
        <a href="https://www.metoffice.gov.uk/" target="_blank" rel="noreferrer" className="underline">
          Met Office
        </a>{' '}
        ·{' '}
        <a href="https://www.weathercompany.com/" target="_blank" rel="noreferrer" className="underline">
          The Weather Company
        </a>{' '}
        ·{' '}
        <a href="https://librewxr.net/" target="_blank" rel="noreferrer" className="underline">
          LibreWXR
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
    <article className="prose-page rounded-xl border bg-card p-5">
      <h1>Privacy</h1>
      <p>Last updated December 28, 2026.</p>
      <h2>The short version</h2>
      <p>
        NextWeather has no accounts and sets no tracking cookies. Your saved locations, units, and theme are stored
        in your own browser (localStorage). Most weather data is fetched directly from public providers by your
        browser; a small Worker API on this site handles history, AI summaries, UK warnings, and pollen, described
        below. It stores no accounts, no cookies, and nothing that identifies a person.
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
        Forecast and air-quality requests go to Open-Meteo, US alerts to the National Weather Service
        (api.weather.gov), UK warnings to the Met Office, pollen (where available) to The Weather Company, radar
        tiles to LibreWXR (RainViewer as fallback), and map/terrain tiles to OpenFreeMap/OpenStreetMap, Mapterhorn, and Esri. Each
        provider sees your IP address and the coordinates you asked about, under their own privacy policies. We do
        not sell or share anything ourselves.
      </p>
      <h2>Historical data and AI summary</h2>
      <p>
        To show history, AI summaries, UK warnings, and pollen, the site sends the coordinates you are viewing,
        rounded in your browser to a roughly 1 km grid before they are sent, plus the place name, to our own
        Worker. Exact coordinates are never sent to or stored by that API. The Worker stores daily weather
        history and cached AI summaries in a Cloudflare D1 database keyed by that grid cell, never by name and
        never tied to you; it does not store exact positions or per-visitor timestamps. There are no accounts, so
        nothing stored can identify a person. AI summaries are generated by Cloudflare Workers AI from forecast
        or official alert facts our server fetches; no personal data is sent to the model.
      </p>
      <h2>Offline cache</h2>
      <p>
        The last forecast for each location you view is cached in your browser so the app still shows something
        offline. Clear your browser site data to remove it.
      </p>
    </article>
  );
}

function TermsPage() {
  return (
    <article className="prose-page rounded-xl border bg-card p-5">
      <h1>Terms</h1>
      <p>Last updated December 22, 2026.</p>
      <h2>Use of this site</h2>
      <p>
        NextWeather is a free, non-commercial weather dashboard provided as-is, without warranties of any kind.
        Weather data comes from Open-Meteo, the National Weather Service, and LibreWXR, and forecasts can be wrong,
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
        <li>US alerts by the National Weather Service / NOAA (public domain). UK warnings by the Met Office, Crown copyright.</li>
        <li>
          Radar by <a href="https://librewxr.net/">LibreWXR</a> (CC BY 4.0), with{' '}
          <a href="https://www.rainviewer.com/">RainViewer</a> as fallback.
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
    </article>
  );
}

// AI summary folded into the hero box. State is keyed by location so
// switching locations swaps to a skeleton immediately and a previous
// location's summary can never render for the new one; failure falls
// back to the rule-based text for the new location.
const aiSummaryCache = new Map<string, string | null>();
function useAiSummary(place: Place): { summary: string | null; loading: boolean } {
  const key = `${place.lat},${place.lon}`;
  const [state, setState] = useState<{ key: string; summary: string | null; loading: boolean }>(() =>
    aiSummaryCache.has(key)
      ? { key, summary: aiSummaryCache.get(key) ?? null, loading: false }
      : { key, summary: null, loading: true },
  );
  useEffect(() => {
    if (aiSummaryCache.has(key)) {
      setState({ key, summary: aiSummaryCache.get(key) ?? null, loading: false });
      return;
    }
    let cancelled = false;
    setState({ key, summary: null, loading: true });
    const rounded = roundedCoords(place);
    const q = new URLSearchParams({ lat: rounded.lat, lon: rounded.lon, name: chipLabel(place) });
    fetch(`/api/summary?${q}`)
      .then((r) => r.json())
      .then((data: { summary?: string | null }) => {
        // Only successes are cached; a failure retries on next visit.
        if (data.summary) aiSummaryCache.set(key, data.summary);
        if (!cancelled) setState({ key, summary: data.summary ?? null, loading: false });
      })
      .catch(() => {
        if (!cancelled) setState({ key, summary: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [key, place]);
  // Derived during render: on location switch the stored key no longer
  // matches, so loading is true on the very first frame.
  if (state.key !== key) {
    return aiSummaryCache.has(key)
      ? { summary: aiSummaryCache.get(key) ?? null, loading: false }
      : { summary: null, loading: true };
  }
  return { summary: state.summary, loading: state.loading };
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
    const rounded = roundedCoords(place);
    const q = new URLSearchParams({
      lat: rounded.lat,
      lon: rounded.lon,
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
            {longDateLabel(data.range.start)} to {longDateLabel(data.range.end)}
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
          <Suspense fallback={<Skeleton style={{ height: 280 }} />}>
            <HistoryChart days={data.days} units={units} />
          </Suspense>
          <div className="mt-3 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            <Detail
              k={`Highest in ${rangeDays} days`}
              v={data.stats.recordHigh ? formatTemp(data.stats.recordHigh.value, units) : '--'}
              s={data.stats.recordHigh ? longDateLabel(data.stats.recordHigh.date) : ''}
            />
            <Detail
              k={`Lowest in ${rangeDays} days`}
              v={data.stats.recordLow ? formatTemp(data.stats.recordLow.value, units) : '--'}
              s={data.stats.recordLow ? longDateLabel(data.stats.recordLow.date) : ''}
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
        </>
      )}
    </SectionCard>
  );
}
