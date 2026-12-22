# NextWeather

A free, public weather dashboard: current conditions, hourly and 10-day
forecasts, animated radar, NWS alerts, and air quality. No accounts, no
tracking cookies. Built like the approved v1 mockup (`mockup.html`);
feature plan in `PLAN.md`.

Repo: `SomethingSpring/WeatherCenter` (private). Worker name:
`nextweather`. Domain not decided yet; sitemap/OG URLs are placeholders
until then.

## Stack

- Vite + React + TypeScript + Tailwind CSS v4
- shadcn-style components, hand-rolled primitives in
  `src/components/ui/primitives.tsx` (no shadcn CLI; same visual language,
  less build weight)
- Inline SVG icons only (`src/components/icons.tsx`), no CDN icon packs
- Leaflet (npm) for the radar map
- Cloudflare Worker static assets + SPA fallback (`wrangler.toml`,
  `public/_headers` for security headers/CSP)
- PWA: `public/manifest.webmanifest`, icons in `public/icons/`,
  service worker in `public/sw.js` (app shell cache + network-first
  weather API cache for offline last-forecast)

## Data sources (all free, no API key)

| Source | Used for | Notes |
| --- | --- | --- |
| [Open-Meteo](https://open-meteo.com/) | Forecast, hourly, daily, geocoding search, air quality | CC BY 4.0 attribution in footer. Free tier is non-commercial, ~10,000 calls/day fair use. Keep the site free/non-commercial or buy a plan before monetizing. |
| [NWS api.weather.gov](https://www.weather.gov/documentation/services-web-API) | Active alerts by point | Public domain. US only. Browsers cannot set the requested User-Agent header, so a future Worker proxy should set it (see below). |
| [RainViewer](https://www.rainviewer.com/api.html) | Radar tiles, past 2 hours | Free for personal/educational/small community use, attribution required (shown on map + footer). Max radar zoom 7 (layer uses `maxNativeZoom: 7`). LibreWXR is a drop-in alternative if limits bite. |
| Esri / OpenStreetMap | Basemap tiles (gray canvas base + reference labels) | Attribution on map + footer. CARTO's free tiles now watermark without an API key, so Esri canvas tiles are used instead. |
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
  (`nw:*` keys). Nothing is stored server-side.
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

## Deploy (not done yet)

Domain and deploy are Caleb's call. When ready:

```bash
npm run build
npx wrangler deploy   # Worker "nextweather", assets from ./dist
```

Before first deploy: replace the placeholder host in
`public/sitemap.xml`, add the custom domain/route in Cloudflare, and
verify security headers on the live URL (asset headers come from
`public/_headers`, which Workers serves for static files).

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
- Pollen: Open-Meteo pollen is Europe-only, so US locations show
  "Pollen data not available here" honestly.
- Alerts are US-only (NWS); non-US locations show an honest
  "alerts unavailable" state instead of a false all-clear.
- No accounts, push notifications, historical data, or compare view;
  those are v2 in `PLAN.md`.
