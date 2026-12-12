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

## Docker elsewhere

```sh
docker build -t vigil \
  --build-arg CESIUM_ION_TOKEN=... --build-arg GOOGLE_MAPS_API_KEY=... .
docker run --rm -p 127.0.0.1:4173:4173 \
  -e GEV_ALLOWED_HOSTS=vigil.example.org vigil
```

`docker compose up` still runs the development server on your checkout
(`target: dev` in `compose.yaml`).
