# NextWeather - Feature Plan

Drafted 2026-12-22. Audience: public (Caleb, 2026-12-22). Name: NextWeather. Repo: SomethingSpring/NextWeather (private, renamed from WeatherCenter). Radar in v1. Default location: geolocation first, Lakewood fallback. Live 2026-12-22 at nextweather.lakewoodlodge.workers.dev; custom domain TBD.

## Stack (proposed, matches Caleb's other builds)
- Vite / React / TypeScript / Tailwind / shadcn, Vadivam icons
- Dark by default, light/system themes, compact, mobile-first
- Cloudflare Worker (static assets + API proxy/cache), installable PWA
- No accounts in v1; saved locations and settings in localStorage

## Data sources (all free, no API key)
- Open-Meteo: current, hourly, daily up to 16 days, geocoding search,
  air quality (US AQI, PM2.5, pollen), historical archive back to 1940.
  Non-commercial fair use ~10,000 calls/day, so cache in the Worker.
- NWS api.weather.gov: official US alerts, forecast text, observations.
  Free, User-Agent required, US only. Proxy through Worker to set it.
- LibreWXR: HD radar tiles (512px, zoom 12, past 2h + 1h nowcast),
  CC BY 4.0. RainViewer is the automatic fallback (free tier zoom 7).

## V1 - core dashboard
- Location: search by city/ZIP, geolocation button, saved favorites,
  Denver/Lakewood default, recent locations
- Current conditions: temp, feels like, condition, high/low, wind +
  gusts + direction, humidity, dew point, pressure, visibility,
  cloud cover, UV, sunrise/sunset, moon phase
- Next 24-48 hours: hourly strip + temp/precip charts, precip chance
  and amount, snow amount
- 7-10 day forecast: expandable days with hourly detail
- Alerts: NWS active alerts banner + detail, severity colors, expiry
- Radar: animated map, play/pause, timeline scrub, opacity
- Air quality: US AQI, PM2.5, pollen
- Plain-English summary line ("Snow starting around 9 PM, 2-4 in by morning")
- Units toggle F/C, mph/kmh; theme toggle; auto-refresh, stale-data badge
- Offline: last forecast cached, PWA install

## V2 - depth
- Minutely precip nowcast ("rain starts in 23 min")
- Charts page: temp, precip, wind, pressure trends; compare locations
- Historical: this day last year, records, normals (Open-Meteo archive)
- Winter mode: snow totals, road-impact style summary, freeze warnings
- Push notifications for severe alerts on saved locations (Web Push)
- Shareable location URLs, embeddable widget
- Colorado extras: mountain/pass conditions links, fire weather / red
  flag, smoke map layer

## Later / maybe
- Accounts + synced favorites (only if public)
- AI briefing in SponsorAI style (terse bullets, no preamble)
- Severe weather center: watch/warning map, storm reports
- Calendar-aware heads-up (meeting nights, travel days)

## Public-site requirements (added 2026-12-22)
- Attribution footer: Open-Meteo, NWS, RainViewer (required by their terms);
  keep it free/non-commercial or revisit Open-Meteo + RainViewer licensing
- Worker-side caching + rate limiting so public traffic cannot burn the
  free API quotas; graceful stale-data fallback when a source is down
- SEO: prerendered landing + per-location URLs, sitemap, OG cards, real 404s
  (same pattern as the LLAAA website)
- Privacy: geolocation opt-in only, never stored server-side; no tracking
  cookies in v1; privacy + terms pages; "not for life-safety decisions,
  check NWS" disclaimer on alerts
- Accessibility: keyboard nav, screen-reader labels, contrast in both themes
- Abuse/security headers, CSP, no user content in v1 so no moderation surface
- Analytics: Cloudflare Web Analytics (cookieless) if Caleb wants numbers

## Decisions
- Name NextWeather, repo SomethingSpring/WeatherCenter, radar v1,
  geolocation-first default (Caleb, 2026-12-22)
- Still open: domain, deploy target/date

## Shipped after v1 (2026-12-22)
- shadcn dashboard-01 sidebar layout with selectable data views
  (Overview/Hourly/10-Day/Radar/Conditions/Air Quality/Sun & Moon/Alerts)
- 3D radar: MapLibre GL JS + OpenFreeMap (light) / Esri dark basemap +
  Mapterhorn DEM terrain, RainViewer draped, 2D/3D toggle, lazy-loaded
- D1 historical data (grid-keyed locations, ERA5 backfill, History view)
  and Workers AI summary with D1 cache (2026-12-22)

## Shipped after v1 (2026-12-23 to 2026-12-28)
- react-map-gl terrain radar with smooth preloaded-frame playback,
  Granite hero + per-alert summaries (validated, D1-cached, daily
  budget), UK Met Office NSWWS polygon warnings, full Open-Meteo air
  quality, US pollen behind Weather Company secret (awaiting beta key),
  chart-integrated hourly, improved Moon card.
- Audit fix waves 2026-12-28: icons/CSP/SW/validation, privacy
  rounding + abuse caps, worker typecheck/tests + robustness.
  Still open: custom domain + SEO, shareable location URLs, minutely
  nowcast, alert polygons on radar, push notifications.
