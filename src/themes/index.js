/**
 * VIGIL themes (fork addition): the console look, fonts, light/dark mode,
 * accent colors, the status banner and the Themes page. Imported first by
 * src/main.js so the saved theme is on the page before the app renders.
 */
import { createApp } from 'vue';
import './fonts.js';
import './generated/theme-variants.css';
import './themes.css';
import './console.css';
import ThemesPage from './ThemesPage.vue';
import { startTheme } from './themeState.js';

export { openThemes } from './themeState.js';

startTheme();

/** Mounts the Themes page in its own root, outside the app's view tree. */
export function mountThemesPage(doc = globalThis.document) {
  if (!doc?.body || doc.getElementById('vigil-themes-root')) return;
  const host = doc.createElement('div');
  host.id = 'vigil-themes-root';
  doc.body.appendChild(host);
  createApp(ThemesPage).mount(host);
}

/**
 * The console look's status banner: a thin band across the top that marks
 * the data as open-source and public. console.css shows it only while the
 * root has data-look="console" and data-banner (the Themes page's switch).
 */
export function mountBanner(doc = globalThis.document) {
  if (!doc?.body || doc.getElementById('vigil-banner')) return;
  const band = doc.createElement('div');
  band.id = 'vigil-banner';
  band.className = 'vigil-banner';
  band.setAttribute('role', 'note');
  band.setAttribute('aria-label', 'Open source, public data'); // i18n-ignore: banner is English-only for now
  band.setAttribute('translate', 'no');
  for (const [index, text] of ['Open source', 'Public data'].entries()) {
    if (index) {
      const sep = doc.createElement('span');
      sep.className = 'vigil-banner__sep';
      sep.setAttribute('aria-hidden', 'true');
      sep.textContent = '//';
      band.appendChild(sep);
    }
    const part = doc.createElement('span');
    part.textContent = text; // i18n-ignore: banner is English-only for now
    band.appendChild(part);
  }
  doc.body.prepend(band);
}

function mountAll() {
  mountBanner();
  mountThemesPage();
}

if (globalThis.document?.readyState === 'loading') {
  globalThis.document.addEventListener('DOMContentLoaded', mountAll, {
    once: true,
  });
} else {
  mountAll();
}
