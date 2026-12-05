/**
 * VIGIL offline / air-gapped mode state (fork addition).
 *
 * The mode is enforced by public/vigil-offline-boot.js, which runs first in
 * <head>. Switching it reloads the page: a Content Security Policy cannot be
 * lifted from a page once it is in force, and the boot script has to run
 * before anything else asks the network for anything.
 */
import { browserStorage } from '../browserStorage.js';

export const OFFLINE_KEY = 'vigil.offline';
export const OFFLINE_MAP_STACK = 'offline';
export const BLOCKED_EVENT = 'vigil:offline-blocked';
/**
 * Layers that work with no internet: the on-premises ADS-B receivers
 * (/api/local-receivers, the one API route the boot script lets through).
 * A link that turns on any other layer opens without it while offline —
 * restoring a networked layer would only wait on a refused feed.
 */
export const OFFLINE_LAYER_IDS = Object.freeze(['local-adsb']);

/** Whether this page started in offline mode (the boot script's verdict). */
export function isOffline() {
  if (globalThis.__vigilOffline?.on === true) return true;
  return (
    globalThis.document?.documentElement?.hasAttribute?.('data-offline') ===
    true
  );
}

/** Requests refused since the page started, and the most recent ones. */
export function blockedRequests() {
  const state = globalThis.__vigilOffline;
  return {
    count: Number(state?.blocked) || 0,
    recent: Array.isArray(state?.recent) ? [...state.recent] : [],
  };
}

/** A view hash without `map=offline`, so the default map is used. */
export function withoutOfflineMap(hash) {
  const body = String(hash ?? '').replace(/^#/, '');
  if (!body) return '';
  const kept = body
    .split('&')
    .filter((part) => part !== `map=${OFFLINE_MAP_STACK}`);
  return kept.length ? `#${kept.join('&')}` : '';
}

/** Switches the mode and reloads the page so the boot script applies it. */
export function setOffline(on, { storage = browserStorage(), reload } = {}) {
  try {
    if (on) storage?.setItem(OFFLINE_KEY, '1');
    else storage?.removeItem(OFFLINE_KEY);
  } catch {
    // Storage refused: the ?offline= query below still carries the choice.
  }
  const go =
    reload ??
    (() => {
      const url = new URL(globalThis.location.href);
      url.searchParams.set('offline', on ? '1' : '0');
      // Back online, the view returns to the default map rather than staying
      // on the low-resolution offline imagery the hash named.
      if (!on) url.hash = withoutOfflineMap(url.hash);
      globalThis.location.replace(url.href);
    });
  go();
}
