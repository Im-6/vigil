/**
 * VIGIL offline / air-gapped mode (fork addition): the in-app side. The
 * enforcement itself runs earlier, in public/vigil-offline-boot.js.
 *
 * While offline this module:
 *  - serves the Material Symbols icon font from the app (Google's copy is
 *    blocked), through offlineIcons.css, which applies only while offline;
 *  - mounts the offline badge under the top toolbar.
 * The map falls back to the bundled Natural Earth imagery through the map
 * sources (src/maps/defaultSources.js) and the share-link guard.
 */
import { createApp } from 'vue';
import OfflineBadge from './OfflineBadge.vue';
import { isOffline } from './state.js';
// The icon font for offline use; see the stylesheet.
import './offlineIcons.css';

export { isOffline, setOffline } from './state.js';

function mountBadge(doc) {
  if (!doc.body || doc.getElementById('vigil-offline-root')) return;
  const host = doc.createElement('div');
  host.id = 'vigil-offline-root';
  doc.body.appendChild(host);
  createApp(OfflineBadge).mount(host);
}

const doc = globalThis.document;
if (doc && isOffline()) {
  if (doc.readyState === 'loading')
    doc.addEventListener('DOMContentLoaded', () => mountBadge(doc), {
      once: true,
    });
  else mountBadge(doc);
}
