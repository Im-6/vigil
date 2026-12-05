/**
 * VIGIL offline / air-gapped mode (fork addition): the in-app side. The
 * enforcement itself runs earlier, in public/vigil-offline-boot.js.
 *
 * While offline this module:
 *  - serves the Material Symbols icon font from the app (Google's copy is
 *    blocked), with the class rule Google's stylesheet would have supplied;
 *  - mounts the offline badge under the top toolbar.
 * The map falls back to the bundled Natural Earth imagery through the map
 * sources (src/maps/defaultSources.js) and the share-link guard.
 */
import { createApp } from 'vue';
import iconFontUrl from '@fontsource/material-symbols-outlined/files/material-symbols-outlined-latin-400-normal.woff2?url';
import OfflineBadge from './OfflineBadge.vue';
import { isOffline } from './state.js';

export { isOffline, setOffline } from './state.js';

/** The icon font and class Google's stylesheet supplies online. */
function installLocalIconFont(doc) {
  const style = doc.createElement('style');
  style.id = 'vigil-offline-icons';
  style.textContent = `
@font-face {
  font-family: 'Material Symbols Outlined';
  font-style: normal;
  font-weight: 400;
  font-display: block;
  src: url(${JSON.stringify(iconFontUrl)}) format('woff2');
}
:where(:root[data-offline]) .material-symbols-outlined {
  font-family: 'Material Symbols Outlined';
  font-weight: normal;
  font-style: normal;
  font-size: 24px;
  line-height: 1;
  letter-spacing: normal;
  text-transform: none;
  display: inline-block;
  white-space: nowrap;
  word-wrap: normal;
  direction: ltr;
  -webkit-font-feature-settings: 'liga';
  font-feature-settings: 'liga';
  -webkit-font-smoothing: antialiased;
}`;
  doc.head.appendChild(style);
}

function mountBadge(doc) {
  if (!doc.body || doc.getElementById('vigil-offline-root')) return;
  const host = doc.createElement('div');
  host.id = 'vigil-offline-root';
  doc.body.appendChild(host);
  createApp(OfflineBadge).mount(host);
}

const doc = globalThis.document;
if (doc && isOffline()) {
  installLocalIconFont(doc);
  if (doc.readyState === 'loading')
    doc.addEventListener('DOMContentLoaded', () => mountBadge(doc), {
      once: true,
    });
  else mountBadge(doc);
}
