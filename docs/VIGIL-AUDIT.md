# VIGIL — Phase 1 Audit (against the Roadmap & Security Blueprint)

Audit of the VIGIL codebase (fork of God's Eye View) against
`VIGIL_Project_Roadmap_and_Security_Blueprint.pdf`. Each item states what the
code actually does today, with file references, and what — if anything — is
left to do.

## Stack correction

The blueprint describes **React + Framer Motion + Zod**. VIGIL is:

| Layer | Actual technology |
|---|---|
| UI | **Vue 3** single-file components + Pinia stores, own UI kit (`src/ui/kit/`) |
| 3D | **CesiumJS** (WebGL) via `vite-plugin-cesium` |
| Build / server | **Vite 6**; the Vite server *is* the backend (API proxies run as middleware, `server/`) |
| Styling | Hand-written CSS (`style.css` → `src/ui/styles/*`), Tailwind v4 (`tw:` prefix), generated light/accent themes (`src/themes/`) |
| Motion | CSS transitions/animations (no Framer Motion) |

React-specific advice (e.g. `dangerouslySetInnerHTML`) maps to Vue's `v-html`.
Rewriting the UI in React to match the blueprint is **not recommended**: it
would discard ~165 components and the upstream update stream without adding
capability.

## Section 4 — Security concerns

| # | Concern | Status | Evidence |
|---|---|---|---|
| 1 | DOM XSS & URL hash injection | **Hardened (this audit)** | Parser: `src/sharelink.js` `_parseShareHash`. Already rejected non-finite lat/lon; bloom (0–200), sharpen (0–100), detection, scope and fade values were clamped downstream; `hud` is normalized by `normalizeHudLayout()` and unknown `map` ids fall back in `src/maps/controller.js`. **Gap closed:** `src/share/hashGuards.js` now clamps `lat` to ±90, `pitch` to ±90, `alt` to 1 m–1,000,000 km, and whitelists `hud` / `map` / `bv` at the boundary. Tests: `src/share/hashGuards.test.mjs` (including `<script>`/`onerror` payloads). |
| 2 | Malicious telemetry → XSS in HUD cards | **Already mitigated** | Vue escapes all `{{ }}` interpolation. Only **2** `v-html` uses exist, both rendering constant bundled SVG (`StoryTimeline.vue`, `StoriesView.vue`), never feed data. No `innerHTML`/`insertAdjacentHTML` writes in app code. Cesium's HTML InfoBox is disabled (`src/render/cesium/applicationViewer.js`: `infoBox: false`). A strict CSP is served (`build/vite.js` `BROWSER_CSP`: `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, script allowlist). |
| 3 | API key exposure | **Mostly mitigated; one design trade-off** | Paid/secret keys (OpenAI, Gemini, OpenSky OAuth, etc.) stay server-side in the Vite middleware proxies, with Host-allowlist (`GEV_ALLOWED_HOSTS`), origin checks and per-IP rate limits (`GEV_RATELIMIT_*`). The browser Provider Settings panel is disabled on the public deploy (`GEV_KEY_SETUP_TRUSTED_PEERS=none`). **Trade-off:** `GOOGLE_MAPS_API_KEY` and `CESIUM_ION_TOKEN` are compiled into the client bundle — that is how Google Maps JS / 3D Tiles and Cesium ion browser tokens are designed to work. Mitigation is provider-side: restrict the Google key to the VIGIL domains (HTTP-referrer restriction) and API set, and set a quota. No such keys are configured on the current deploy. |
| 4 | OPSEC / referrer leaks of hash coordinates | **Not a real leak; offline mode closes the rest** | Browsers never send the URL fragment (`#lat=…`) in `Referer` (URL standard), so tile servers cannot see viewport coordinates from the hash. With the default `strict-origin-when-cross-origin`, they see only the site origin. Feeds that fetch third-party media already set `referrerPolicy: 'no-referrer'` (news, library, Parquet sources, place photos). A global `no-referrer` would also hide the origin, **but breaks Google keys restricted by HTTP referrer** — only apply it if keys are restricted another way. Third-party tile hosts still see the user's IP and requested tiles; a self-hosted PMTiles option (below) is the real fix. |
| 5 | WebGL resource exhaustion | **Already mitigated** | `webglcontextlost` handling (`src/render/cesium/ports.js`), render-error recovery (`src/render/cesium/renderFailure.js`, `frame.js`), and per-layer render caps (e.g. ALPR 1,500, installations 700, trail points 400–2,000, GTFS 50,000 records) in each layer's `policy.js`. |

## Section 2 — Baseline formalization

| Item | Status |
|---|---|
| Stateful URL hash schema | **Exists and documented**: `docs/SHARE-LINK-FORMAT.md`; compact codec `src/share/viewCodec.js` (enum-whitelisted fields, versioned); long form in `src/sharelink.js` with 500 ms debounced writes. Boundary guard added (above). |
| Provider / config registry | **Exists**: map stacks `src/maps/registry.js` + `defaultSources.js`; data providers `server/providers/*`; visual styles `src/view/`. |
| WebGL memory & LOD | **Exists**: layer `destroy()` lifecycles, per-layer render caps, and an adaptive tile level-of-detail (`maximumScreenSpaceError` scaling in `src/render/cesium/quality.js`). |
| HUD / canvas decoupling | **Exists**: Cesium canvas in `#cesiumContainer`; HUD/UI in separate Vue roots with pointer-event pass-through (e.g. `pointer-events: none` overlays, tested in `firstRunExperience.test.mjs`). |

## Section 3 — Feature roadmap

| Step | Status | Notes |
|---|---|---|
| 1. Categorized layer controller + density | **Exists** | Data Layers panel grouped by domain (Movement, …); density `dm=DENSE/BALANCED/SPARSE` + `dd` percent in the hash. |
| 2. Multi-feed ingestion + inspection drawer | **Exists** | ADS-B (adsb.lol, OpenSky), AIS, CelesTrak/TLE, FIRMS and 100+ sources (`DATA_SOURCES.md`); entity cards show heading/alt/speed/source with trails. |
| 3. Timeline scrubber | **Done** | World Timeline (`src/ui/views/panels/WorldTimeline.vue`) scrubs time-aware layers (weather, satellites, launches) at real-time, 1 min/s, 1 h/s, 1 d/s, 1 wk/s. Track replay (`src/replay/`) records every flight, military aircraft and vessel the live feeds show into a per-contact ring buffer (aircraft every 20 s for the last hour, vessels every minute for the last 2 h) and answers the World Timeline's snapshot-at-a-time requests from it, so the three layers scrub and play back what this browser saw, with trails and selected tracks drawn as they were. The recording stays in memory: nothing is stored or sent, and a reload starts empty. The timeline bar appears once a minute is recorded. Wired in `src/standalone/trackReplay.js`. Tests: `src/replay/*.test.mjs`, `src/standalone/trackReplay.test.mjs`. |
| 4. Geofencing + alerts | **Done** | Draw an area (TOOLS ▸ Draw), press its radar **Watch** button: VIGIL checks flights, military aircraft and vessels every 5 s (`src/geofence/`) and toasts each entry/exit. Only observed crossings alert — a contact must be seen on one side, then the other — so feed refreshes and dropouts don't cause false alarms. After an alert, that contact stays quiet at that area for a minute, then one alert says where it settled, so a ship at anchor on the edge does not alert at every position update. Removed shapes stop their fence; hidden ones pause. Translated into all 14 languages. Tests: `src/geofence/watcher.test.mjs`. |
| 5. Offline / air-gapped mode | **Done** | Cloud-off button in the top toolbar (or `?offline=1`). `public/vigil-offline-boot.js` runs first in `<head>`: it installs a same-origin-only CSP and wraps fetch/XHR/WebSocket/EventSource/sendBeacon so external hosts and the server's `/api/` provider proxies are refused (only `/api/local-receivers`, on-prem SDR, stays open). Third-party font links sit in an inert `<template>` so the preload scanner never fetches them. The globe uses Cesium's bundled Natural Earth II imagery on the bare ellipsoid; icons use a bundled Material Symbols font; networked layers are not switched on (the saved choice is kept for going back online). Verified in the browser: **0 external requests, 0 bytes**, and the badge counts every refusal. Tests: `src/offline/offline.test.mjs`. |

## Recommended next phases (in order)

1. ~~Geofence alerts~~ — done (see Step 4).
2. ~~Offline / air-gapped mode~~ — done (see Step 5).
3. ~~Track history replay~~ — done (see Step 3).
4. **Key hygiene doc** — when Google/Cesium keys are added to Render, restrict
   them by referrer/domain and quota (provider consoles, not code).
