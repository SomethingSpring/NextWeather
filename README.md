# NextWeather

A free, public weather dashboard: current conditions, hourly and 10-day
forecasts, animated radar, NWS alerts, and air quality. No accounts, no
tracking cookies. Built like the approved v1 mockup (`mockup.html`);
feature plan in `PLAN.md`.

Repo: `SomethingSpring/NextWeather` (private, renamed from WeatherCenter). Live at
https://nextweather.lakewoodlodge.workers.dev (Lakewood Lodge Cloudflare
account, Workers Builds push-to-deploy from `main`). Custom domain not
decided yet; sitemap/OG URLs are placeholders until then.

## Stack

- Vite + React + TypeScript + Tailwind CSS v4
- Real shadcn components (CLI, radix-nova style, `components.json`):
  dashboard-01 layout with collapsible icon sidebar (`SidebarProvider`,
  `SidebarInset`, mobile sheet), selectable views (Overview, Hourly,
  10-Day, Radar, Conditions, Air Quality, Sun & Moon, Alerts), search +
  saved locations in the sidebar. Lucide icons via npm, plus inline SVG
  weather icons (`src/components/icons.tsx`); no CDN icon packs.
- react-map-gl (MapLibre entry point, lazy-loaded chunk) for the 3D
  radar: pitch + terrain exaggeration 1.3, TerrainControl toggle,
  HD radar frames draped over terrain
- Cloudflare Worker: static assets + SPA fallback + `/api/*`
  (`worker/index.ts`, `run_worker_first`), D1 `nextweather-history`
  (id `9c823bc4-d891-434b-a180-0f3bd1d4907a`, migrations in
  `migrations/`), Workers AI binding, daily cron snapshot for seeded
  Colorado locations. Security headers/CSP in `public/_headers`.
- PWA: `public/manifest.webmanifest`, icons in `public/icons/`,
  service worker in `public/sw.js` (app shell cache + network-first
  weather API cache for offline last-forecast)

## Data sources (free tiers; Met Office/TWC keys are Worker secrets)

| Source | Used for | Notes |
| --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/) | Forecast, hourly, daily, geocoding search, air quality | CC BY 4.0 attribution in footer. Free tier is non-commercial, ~10,000 calls/day fair use. Keep the site free/non-commercial or buy a plan before monetizing. |
| [NWS api.weather.gov](https://www.weather.gov/documentation/services-web-API) | Active alerts by point | Public domain. US only. Browsers cannot set the requested User-Agent header, so a future Worker proxy should set it (see below). |
| [LibreWXR](https://librewxr.net/) | HD radar tiles, past 2 hours + 1 hour nowcast | Public instance, RainViewer-v2-compatible metadata, 512px tiles to zoom 12, CC BY 4.0 attribution (map + footer). |
| [RainViewer](https://www.rainviewer.com/api.html) | Radar fallback | Automatic fallback if LibreWXR metadata/tiles fail. Free tier caps zoom at 7 (blurry past that), attribution required. |
| OpenFreeMap / OpenStreetMap | Light-theme vector basemap (`tiles.openfreemap.org/styles/liberty`) | Free, no key, no limits stated. Attribution on map + footer. |
| Esri / OpenStreetMap | Dark-theme basemap (gray canvas base + reference labels) | OpenFreeMap has no dark style. Attribution on map + footer. |
| Mapterhorn | Terrain DEM tiles (terrarium WebP) for 3D elevation + hillshade | Free, attribution on map + footer. |
| react-map-gl + MapLibre GL JS | 3D map renderer (MIT/BSD) | Lazy-loaded; worker runs from blob (CSP `worker-src blob:`). |
| Met Office DataHub NSWWS | UK warning polygons | Key in Worker secret `METOFFICE_API_KEY`; regional RSS fallback. Crown copyright. |
| The Weather Company | US pollen 5-day | Key in Worker secret `WEATHERCOMPANY_API_KEY` (beta waitlist at last check); card hidden until configured. |
| Zippopotam | US ZIP -> coordinates | Only for 5-digit ZIP searches. |
| BigDataCloud | Reverse geocode for geolocation label | Only when the user grants location. Falls back to "Current location". |

Forecast data is requested in imperial units; the °C toggle converts
client-side (`src/lib/weather.ts`, unit-tested).

## Behavior

- First visit: asks for browser geolocation once. Granted -> forecast
  opens where you are. Denied/unavailable/timeout -> Lakewood, CO
  fallback, remembered, no re-nagging. A saved last location or
  favorite selection is never overridden. Manual Locate button in the
  header re-runs geolocation any time.
- Favorites (seeded Lakewood/Denver/Boulder/Colorado Springs), units,
  theme (dark/light/system), and last location persist in localStorage
  (`nw:*` keys, schema-validated on load). Server-side storage is only
  grid-cell weather history + cached AI summaries (below); exact
  coordinates are rounded to ~1.1 km in the browser before any
  `/api/*` call and never stored.
- Auto-refresh every 15 minutes; last forecast per location is cached
  in localStorage and shown with a Stale badge if a refresh fails.
- Privacy and Terms at `/privacy` and `/terms` (client routes; SPA
  fallback in `wrangler.toml`).

## Develop

Node 22 recommended (this workspace: `~/workspace/.tools/node22/bin`).

```bash
npm install
npm run dev      # local dev server
npm test         # vitest, pure logic in src/lib/weather.test.ts
npm run build    # tsc --noEmit && vite build -> dist/
npm run preview  # serve the production build locally
```

## Deploy

Live at https://nextweather.lakewoodlodge.workers.dev. Workers Builds
(trigger on `main`: `npm run build` + `npx wrangler deploy`, build token
4) deploys every push. Manual fallback: `npm run build && npx wrangler
deploy`. Asset security headers come from `public/_headers`.

PNG PWA icons are generated at build time by
`scripts/generate-icons.mjs` (base64 source in repo, since the push
path is text-only); `npm run build` materializes `public/icons/*.png`
before Vite copies them to `dist/`. Missing asset paths return real
404s from the Worker instead of the SPA shell.

### Future: Worker API proxy

v1 fetches providers directly from the browser. Before heavy public
traffic, add a Worker `/api/*` proxy that caches Open-Meteo/NWS/
RainViewer responses at the edge (protects free quotas), sets a proper
NWS User-Agent, and rate-limits per IP. The client fetch layer is
isolated in `src/lib/api.ts` so this is a base-URL change, not a rewrite.

## Known gaps / stubs

- No Worker API proxy/cache yet (above); free quotas are per-visitor IP
  today, which is fine at small scale.
- SEO is basics only (title/meta/OG/robots/sitemap placeholder). No
  prerendered per-location pages yet; that is the LLAAA-site pattern if
  search traffic matters.
- Pollen: Open-Meteo pollen is Europe-only. The Pollen card is
  hidden entirely where no pollen data exists for the location.
- Alerts cover the US (NWS) and UK (Met Office NSWWS/RSS); other
  locations show an honest not-covered state instead of a false
  all-clear.
- No accounts, push notifications, or compare view yet; those are v2
  in `PLAN.md`. Historical data shipped (below).

## History + AI summary (2026-12-22)

- Location identity is the 2dp coordinate grid cell only
  (`src/lib/history.ts`): `locations.grid_key` is unique, history and
  AI rows key by `location_id`, names are display metadata + aliases.
  Same-name places cannot collide; renames cannot split a location.
  Concurrent first requests converge via INSERT OR IGNORE + SELECT.
- `GET /api/history?lat&lon&name&days=30|90`: checks D1, backfills only
  missing date ranges from Open-Meteo Archive (ERA5, daily in location
  local timezone, stored per row with source + fetched_at). Final data
  lags ~6 days; recent days are excluded until final, never overwritten
  by partial data (upsert guard on provisional/fetched_at).
- `GET /api/summary?lat&lon&name`: server fetches forecast facts,
  prompts Workers AI (`@cf/ibm-granite/granite-4.0-h-micro`) to use
  only those numbers, caches in D1 by location + hour/facts hash so
  repeat views cost 0 neurons (model is part of the cache key).
  Per-IP rate limits; any AI failure returns fallback and the client
  keeps the rule-based summary. UI: folded into the Overview hero
  "Next 24 hours" box with a Sparkles icon, no separate card.
- `GET /api/alert-summary?source=nws|metoffice&id&lat&lon`: Granite
  summary of one alert individually (Caleb, 2026-12-23, after a massive
  tornado watch). The Worker fetches the alert server-side by id (NWS
  `api.weather.gov/alerts/{id}`; UK via the NSWWS/RSS feed), never
  trusting client text, and caches in D1 `alert_summaries` (migration
  `0003_alert_summaries.sql`) by alert id + content hash + model.
  Prompt compresses county/city lists, preserves times/areas and the
  exact watch-vs-warning type; output that flips watch/warning is
  rejected. 10/min per-IP. Any failure returns `summary:null` and the
  detail sheet keeps the parsed sections + full-text toggle. UI:
  Sparkles summary at the top of the alert detail sheet with an
  "AI summary, can make mistakes" disclaimer.

## UK alerts (2026-12-23)

- UK coords route to `GET /api/alerts-uk?lat&lon`. Primary source:
  Met Office DataHub NSWWS polygon feed. The Worker reads the Atom
  feed at `data.hub.api.metoffice.gov.uk/nswws/v1.1/objects/feed`
  (`apikey` header), follows its `rel="related"` snapshot GeoJSON,
  edge-caches it ~10 min, and point-in-polygon tests the location
  (Polygon/MultiPolygon, holes handled) in `src/lib/uk-alerts.ts`.
  Yellow/amber/red map to Moderate/Severe/Extreme.
- Secret setup: Cloudflare dashboard -> Workers & Pages ->
  `nextweather` -> Settings -> Variables and Secrets -> Add ->
  type Secret, name `METOFFICE_API_KEY`, value = the DataHub
  Warnings subscription key. Takes effect on the next request, no
  redeploy. Verify: `GET /api/alerts-uk?lat=51.5074&lon=-0.1278`
  returns `"feed":"nswws"` (and `"source":"Met Office NSWWS"`).
- Fallback: with no secret, or on any NSWWS failure (non-200, bad
  key, parse error), the Worker serves the keyless Met Office
  regional RSS feed instead (region by coarse bounding box,
  `"feed":"rss"`), so deploys are safe before the secret is set.
  US coords keep NWS; elsewhere an honest not-covered state.

## US pollen (2026-12-23, awaiting key)

- `GET /api/pollen?lat&lon`: The Weather Company Daily Pollen
  Forecast Index (5-day, CONUS only), parsed in `src/lib/pollen.ts`
  (total/tree/grass/weed risk + index + count, top species).
  D1 `pollen_cache` (migration `0002_pollen.sql`) keyed by
  location_id + date: one upstream call per grid cell per day.
- Secret setup: Cloudflare dashboard -> Workers & Pages ->
  `nextweather` -> Settings -> Variables and Secrets -> Add ->
  type Secret, name `WEATHERCOMPANY_API_KEY`, value = the Weather
  Company developer beta key. No redeploy needed. Verify:
  `GET /api/pollen?lat=39.7047&lon=-105.0814` returns
  `"available":true` with 5 days.
- Until then (or on upstream failure / outside CONUS) the endpoint
  returns `available:false` with a reason and the Pollen card is
  hidden entirely (Caleb, 2026-12-23); Europe keeps Open-Meteo CAMS
  pollen species in the card when present. Note: whether the beta/free tier includes the pollen
  product is unconfirmed until the key is tested live.

## Audit fixes (2026-12-28)

- Wave 1: build-time PWA icons, external `theme-init.js` (CSP stays
  `script-src 'self'`), SW network-first `/api/*` with ok-only caching,
  24h TTL + size caps, LibreWXR metadata host; Worker validation
  (coords required/in-range 400s, GET-only 405, name cap, NWS host
  pinning, security headers + HSTS on API, real asset 404s).
- Wave 2: coordinates rounded to 2dp client-side (and server-side)
  before `/api/*`; legacy exact coords/last-seen scrubbed in D1
  (migration `0004`); first established display name wins, aliases
  capped/sanitized; hero Granite output validated against facts;
  global daily AI budget (500 generations, D1 `ai_usage`); tighter
  per-IP limits; privacy copy corrected.
- Wave 3: Worker typechecked (`tsconfig` includes `worker/`) with
  handler tests; ErrorBoundary; localStorage schema validation;
  partial fetch failure preserves cached AQI/alerts; AI summary
  failures are retryable, not session-cached.
