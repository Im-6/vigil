# Deploying VIGIL

VIGIL is one Node process: Vite serves the client and runs the API providers
(ADS-B, AIS, Overpass, OpenAI Realtime, ...) as middleware. For a public site,
serve the **production build**, not the development server:

| | `npm run dev` | `npm run build` + `npm start` |
|---|---|---|
| What it serves | Source files, transformed on every request | Optimised, minified bundle from `dist/` |
| First visit after a restart | Waits for dependency optimisation | Immediate |
| Hot-reload socket | Yes | No |
| API providers, Host allowlist, CSP, rate limits | Yes | Yes (same plugins, `configurePreviewServer`) |
| Provider Settings panel (POWER UP, writes `.env`) | Yes | No: set keys in the host's environment |

`npm start` (`scripts/serve-production.mjs`) refuses to start without a build
and says so. It reads `HOST` and `PORT`; with no `HOST` it binds loopback,
except on Render (which sets `RENDER`), where it binds every interface as
Render requires.

## Render

Check which runtime the service uses: **Render dashboard ▸ the VIGIL service ▸
Settings ▸ Build & Deploy**. It shows *Docker* or *Node*.

### Docker runtime

Nothing to change. The Dockerfile's default (last) target is now
`production`, which builds the bundle and runs `npm start`. Render passes the
service's environment variables to the build as build args, so the browser
keys (`GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN`, `MAPILLARY_CLIENT_TOKEN`,
`PHOTON_URL`) are compiled in as before.

### Node runtime

Change two fields under **Settings ▸ Build & Deploy**:

| Field | Value |
|---|---|
| Build Command | `npm ci --include=dev && npm run build` |
| Start Command | `npm start` |

`--include=dev` matters: Vite and its plugins are dev dependencies, and npm
skips them when `NODE_ENV=production` is set. Also add
`PUPPETEER_SKIP_DOWNLOAD=1` under **Environment** so the build does not
download Chromium, which only the QA scripts use.

### Environment, either runtime

Keep what the service already has. In particular:

- `GEV_ALLOWED_HOSTS` must list the public host name (for example
  `vigil-m7xb.onrender.com`), or every page answers 403.
- `GEV_TRUSTED_PROXY_IPS` lets the per-IP rate limits see the visitor's
  address behind Render's proxy.
- Server-side keys (OpenAI, OpenSky, ...) are read at run time; browser keys
  at build time, so a change to `GOOGLE_MAPS_API_KEY` or `CESIUM_ION_TOKEN`
  needs a new deploy, not only a restart.

### The one-minute wake-up

On Render's free instance type the service sleeps after 15 minutes without
traffic, and the next visitor waits about a minute on Render's own loading
page while it starts. The production build makes VIGIL itself start and load
faster once awake, but it cannot remove that wait: only a paid instance type,
which does not sleep, does. That is a plan choice in Render, not a code change.

## What the production server adds

- **Precompressed, long-cached assets.** `npm run build` writes a Brotli
  (`.br`) and a gzip (`.gz`) copy of every script, stylesheet and data file
  (`build/productionAssets.js`), and `npm start` sends those instead of
  compressing each file again for each visitor. Files under `/assets/` carry a
  content hash in their name, so they are cached for a year
  (`Cache-Control: public, max-age=31536000, immutable`); the page itself and
  the files without a hash are still revalidated on every visit.
- **HSTS and an explicit referrer policy** on every page and file
  (`PRODUCTION_HEADERS` in `build/vite.js`), alongside the CSP the development
  server already sends.
- **`GET /api/health`** answers `{"status":"ok","uptimeSeconds":n}` and
  contacts no provider. Point an uptime monitor at
  `https://<your host>/api/health`. Render's own *Health Check Path* field is
  optional: its checks may arrive with a Host header the allowlist does not
  name, so if you set it and Render then reports the service unhealthy, clear
  the field again.
- **`robots.txt`** asks crawlers to stay off `/api/`, whose routes spend
  per-visitor rate limits and, for some providers, the deployment's quota.
- An unhandled promise rejection is logged instead of ending the process.

`npm run smoke:production` checks all of this against the real build; CI runs
it after `npm run build`.

## Feeds on a cloud host

Some public feeds limit or refuse requests from cloud providers' shared
addresses. On the Render deploy (checked 2026-12-24), `/api/flights` answered
`OpenSky proxy error` with and without a position, and `/api/military`
answered adsb.lol's `429 Too Many Requests`, so Flights and Military aircraft
stay empty. Signed-in OpenSky requests are the likeliest way back for Flights:
create an API client in your OpenSky account and set `OPENSKY_CLIENT_ID` and
`OPENSKY_CLIENT_SECRET` in the service's environment (server-side keys, read
at run time, so a restart is enough).

## Docker elsewhere

```sh
docker build -t vigil \
  --build-arg CESIUM_ION_TOKEN=... --build-arg GOOGLE_MAPS_API_KEY=... .
docker run --rm -p 127.0.0.1:4173:4173 \
  -e GEV_ALLOWED_HOSTS=vigil.example.org vigil
```

`docker compose up` still runs the development server on your checkout
(`target: dev` in `compose.yaml`).
