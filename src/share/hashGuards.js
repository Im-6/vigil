/**
 * VIGIL boundary guard for share-link state (fork addition).
 *
 * `ShareLinkManager._parseShareHash` reads the URL hash into a state object.
 * Most fields are already clamped or whitelisted further downstream (bloom,
 * sharpen, detection, HUD layout, map registry), but the camera pose was only
 * checked for being finite: `#lat=500`, `pitch=-400`, `alt=-1e6` or
 * `alt=1e308` reached the camera as-is. This guard runs on the parsed state, before hydration, so
 * every value the hash can carry is in range at the boundary — defense in
 * depth for a link anyone can craft and send.
 */
import { HUD_LAYOUTS, LEGACY_SONAR_HUD_LAYOUTS } from '../hudLayouts.js';
import { OFFLINE_MAP_STACK, isOffline } from '../offline/state.js';

/** Camera altitude bounds in metres: just above the surface to past the Moon. */
export const ALT_MIN_M = 1;
export const ALT_MAX_M = 1e9;

const HUD_NAMES = new Set(
  [...HUD_LAYOUTS, ...LEGACY_SONAR_HUD_LAYOUTS].map((name) =>
    String(name).toLowerCase(),
  ),
);
/** Map stack ids are short lowercase slugs; anything else is not an id. */
const MAP_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));

/** A finite number, or the fallback. */
const finiteOr = (value, fallback) =>
  Number.isFinite(value) ? value : fallback;

/**
 * Returns the parsed share state with every camera value in range and the
 * free-text fields whitelisted. `null` passes through (no restorable view).
 * @param {object|null} state
 * @param {{offline?: boolean}} [options] Offline mode forces the bundled map.
 * @returns {object|null}
 */
export function guardShareState(state, { offline = isOffline() } = {}) {
  if (!state || typeof state !== 'object') return null;
  const lat = Number(state.lat);
  const lon = Number(state.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const hud = String(state.hudVariant ?? '').toLowerCase();
  const map = String(state.mapStack ?? '');
  return {
    ...state,
    lat: clamp(lat, -90, 90),
    // Longitude, heading and roll are periodic (any finite value is a real
    // direction) and the share codec normalizes them, so they stay as given.
    alt: clamp(finiteOr(Number(state.alt), 800), ALT_MIN_M, ALT_MAX_M),
    heading: finiteOr(Number(state.heading), 0),
    pitch: clamp(finiteOr(Number(state.pitch), -35), -90, 90),
    roll: finiteOr(Number(state.roll), 0),
    bloomVersion: state.bloomVersion === 2 ? 2 : 1,
    hudVariant: HUD_NAMES.has(hud) ? hud : 'tactical',
    // Offline mode only has the bundled imagery, whatever the link names.
    mapStack: offline
      ? OFFLINE_MAP_STACK
      : MAP_ID.test(map)
        ? map
        : 'photoreal',
  };
}
