/**
 * VIGIL offline mode (fork addition): refuse switching on layers that need
 * the internet. Registered on the data manager's visibility guards, so every
 * path that turns a layer on — a click, smart layers, a story, the voice
 * assistant — gets the same answer, shown on the layer's row, instead of a
 * feed that can only fail (and a blocked request for the badge to count).
 */
import { t } from '../i18n/index.js';
import { OFFLINE_LAYER_IDS, isOffline } from './state.js';

/** The guard: a refusal reason for networked layers while offline, else null. */
export function offlineLayerGuard({ offline = isOffline } = {}) {
  return (change) => {
    if (!change?.enabled || !offline()) return null;
    if (OFFLINE_LAYER_IDS.includes(change.layerId)) return null;
    return t('Unavailable in offline mode — it needs the internet');
  };
}

/** Installs the guard on a data manager; returns its removal (or a no-op). */
export function installOfflineLayerGuard(dataManager, options) {
  if (typeof dataManager?.addVisibilityGuard !== 'function') return () => {};
  return dataManager.addVisibilityGuard(offlineLayerGuard(options));
}
