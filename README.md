<div align="center">

# VIGIL

**Visual Intelligence for Global Insight & Learning**

A live 3D globe of the planet's public signals: flights, ships, satellites,
weather, fires, earthquakes and public cameras, in one place you can explore
in your browser.

**[Open the live demo](https://vigil-m7xb.onrender.com/)** ·
[Run it yourself](#run-it-yourself) ·
[Deploy it](docs/DEPLOY.md) ·
[What VIGIL adds](#what-vigil-adds) ·
[Credits and license](#credits-and-license)

</div>

> The live demo runs on a free hosting plan. After about 15 minutes with no
> visitors it goes to sleep, so the first visit after that can take about a
> minute to load. Later visits are fast.

---

## What it is

VIGIL brings public data together on one interactive globe, so you can move
between the whole planet and a single aircraft, ship or street. Everything it
shows comes from open sources or from providers you add a key for, and the
code that fetches and draws it is all in this repository.

- **Movement:** live flights, military aircraft and ships, with click-to-track,
  trails and a cockpit view.
- **Space:** satellites from GPS to Starlink, with orbit rings and pass times,
  plus rocket launches.
- **Earth:** clouds, rain radar, lightning, wind, cyclone tracks with forecast
  cones, active fires and earthquakes.
- **Cities:** public cameras placed in 3D, transit, simulated traffic and
  street-level photos.
- **Time:** the World Timeline scrubs weather, satellites and launches through
  time.
- **Tools:** draw on the map, share a view as a link, switch sensor looks
  (FLIR, night vision, CRT), and talk to the globe by voice when you add an
  OpenAI key.

Some layers are estimates, such as simulated traffic and camera viewing
angles, and the app labels them as estimates. [DATA_SOURCES.md](DATA_SOURCES.md)
lists every source and its terms.

## What VIGIL adds

VIGIL is built on [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view)
and follows its updates. On top of it, VIGIL adds:

- **Geofence alerts.** Draw an area with **TOOLS ▸ Draw**, press its **Watch**
  button, and VIGIL checks flights, military aircraft and vessels every
  5 seconds and shows a notice each time one enters or leaves the area.
- **Offline / air-gapped mode.** The cloud-off button in the top toolbar, or
  `?offline=1` in the address, blocks every request to outside hosts before
  the page loads anything. Layers that need the internet say so instead of
  failing quietly.
- **Themes.** A calm analyst-console look by default (graphite panels, one
  muted accent, IBM Plex type, a status banner), the original neon HUD as an
  option, light and dark mode, accent colors and locally bundled fonts, on
  their own Themes page.
- **Security hardening.** Values read from a shared link are checked and
  clamped before use. [docs/VIGIL-AUDIT.md](docs/VIGIL-AUDIT.md) records what
  was checked and what is left.
- **Tailwind CSS** for new interface work, with a `tw:` prefix so it never
  clashes with the existing styles (see `src/tailwind.css`).

## Run it yourself

You need **Node.js 24 (24.14.0 or later) or 26**. No account or API key is
needed to start: the globe opens with Esri satellite imagery and keyless
terrain, and flights, satellites, earthquakes, cameras, radio and launches
work without keys.

```bash
git clone https://github.com/Im-6/vigil.git
cd vigil
npm ci
npm run doctor
npm run dev
```

Then open **`http://localhost:4173`**.

`npm run dev` is the development server, with hot reload and the in-app
**POWER UP** panel for adding keys. To run what a public deployment runs:

```bash
npm run build
npm start
```

`npm start` serves the built app from `dist/`. [docs/DEPLOY.md](docs/DEPLOY.md)
covers Render, Docker and the settings a public server needs.

**With Docker:** `docker compose up` starts the development server in a
container on `http://localhost:4173`, with no Node install needed. Your keys,
cache and logs stay in the cloned folder.

## Add keys for more

Keys are upgrades, not requirements. On a local setup, click **POWER UP** in
the bottom-right corner: it lists every supported key, what it switches on and
where to get it, and saves it for you. On a server, set keys as environment
variables instead (see `.env.example`).

| Key | What it switches on | Cost |
| --- | --- | --- |
| **Cesium ion** | Photorealistic 3D cities and world terrain | Free for eligible personal, non-commercial use |
| **Google Maps** | Direct photorealistic 3D, Google place search, Street View | Metered |
| **OpenAI** | Voice control and the AI scene summary | Metered, with an in-app spend cap |
| **AISStream** | Live ships worldwide | Free key |
| **NASA FIRMS** | Live active fires | Free key |
| **TomTom** | Live traffic speeds | Free key |
| **Mapillary** | Street-level photos | Free key |
| **World News API** | Local news for the country in view | Free key |
| **OpenSky** | More flight polling | Free key, optional |

Browser-side keys (Google Maps, Cesium ion, Mapillary) end up in the page, so
restrict them to your own domain and set quotas in each provider's console.
[SECURITY.md](SECURITY.md) shows how.

## Sharing an instance safely

A local server listens on `localhost` only, so nobody else can reach it. When
you share it on a network or put it on the internet, anyone who can reach it
can use the keys you configured. Before you do:

- set quotas, usage limits and billing alerts with each provider;
- add the hostname you serve it on to `GEV_ALLOWED_HOSTS`;
- keep the per-IP rate limits on (`GEV_RATELIMIT_*`, see `.env.example`).

The in-app key panel turns itself off when the server is shared, so visitors
can't change your keys.

<details>
<summary>Running behind a reverse proxy</summary>

Behind a reverse proxy, put your keys in `.env` or pass them as environment variables - Provider Settings refuses proxied requests on purpose, and so do the News layer, API-key voice and the other key-spending routes unless you list the proxy's address in `GEV_TRUSTED_PROXY_IPS` (ChatGPT OAuth voice and the CCTV Street View fallback stay direct-only) - and add the hostname you serve it on, for example `GEV_ALLOWED_HOSTS=globe.example.lan` (see [Sharing an instance safely](#sharing-an-instance-safely)). Under Docker a proxy on the host reaches the container from the Compose network's gateway address, not from `127.0.0.1`, so list that gateway address: the container log prints it at start, `[Docker] Provider Settings trusts the container gateway (…)`. Compose picks the network's subnet, so the address can change when the network is recreated (`docker compose down`); update the list then, or pin the subnet in a `compose.override.yaml`. The map routes compare the browser's `Origin` with the `Host` the server sees, so the proxy must pass the original `Host` and, when it terminates TLS, `X-Forwarded-Proto`. Caddy does both by default; for nginx add `proxy_set_header Host $http_host;`, `proxy_set_header X-Forwarded-Proto $scheme;` and `proxy_set_header X-Forwarded-For $remote_addr;`. A proxy listed in `GEV_TRUSTED_PROXY_IPS` may send one `X-Forwarded-For` address and one `X-Forwarded-Proto` and no other forwarding header, so with Caddy add `header_up -X-Forwarded-Host` and `header_up -Via` inside `reverse_proxy` (Caddy 2.10 and later always adds `Via`; see [SECURITY.md](SECURITY.md)). On an install outside Docker, a forwarding header also keys the proxy's users apart from your own browser in the rate limits. Under the default Docker bridge network every client on the host, your browser included, reaches the container from its gateway address and shares the same rate-limit buckets.

</details>

[SECURITY.md](SECURITY.md) has the full threat model.

## Responsible use

VIGIL models **events, assets, infrastructure and systems**: aircraft,
vessels, satellites, fires, cameras and cities. It does not search for named
people, recognize faces or track individuals, and changes that would add those
won't be accepted.

> [!IMPORTANT]
> VIGIL is an exploratory view of public and third-party data. Data may be
> delayed, incomplete, modeled, inferred or wrong. Do not use it for flight or
> maritime navigation, emergency response, medical decisions, investment
> decisions or other safety-critical work. Check anything important with an
> authoritative source.

## Documentation

- [docs/DEPLOY.md](docs/DEPLOY.md): production builds, Render and Docker
- [docs/CURRENT-STATE.md](docs/CURRENT-STATE.md): how the app is put together
- [docs/VIGIL-AUDIT.md](docs/VIGIL-AUDIT.md): security audit and roadmap
- [DATA_SOURCES.md](DATA_SOURCES.md): every data source and its terms
- [SECURITY.md](SECURITY.md): keys, sharing and the threat model
- [docs/MCP_SETUP.md](docs/MCP_SETUP.md): connecting AI agents
- [CONTRIBUTING.md](CONTRIBUTING.md): development workflow, tests and checks
  (inherited from God's Eye View)

## Credits and license

VIGIL is a fork of [God's Eye View](https://github.com/bilawalsidhu/gods-eye-view)
by Bilawal Sidhu and Sameh Khamis, released under the MIT License. Almost all
of the globe, its layers and its tooling come from that project, and VIGIL
keeps merging its updates.

VIGIL is an independent project. It is not the official God's Eye View and is
not affiliated with or endorsed by its authors or the owners of that name.

VIGIL is released under the same **[MIT License](LICENSE)**, which keeps the
original copyright notice. Third-party code and data carry their own terms:
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and
[DATA_SOURCES.md](DATA_SOURCES.md).
