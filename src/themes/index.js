/**
 * VIGIL themes (fork addition): fonts, light/dark mode, accent colors and the
 * Themes page. Imported first by src/main.js so the saved theme is on the page
 * before the app renders.
 */
import { createApp } from 'vue';
import './fonts.js';
import './generated/theme-variants.css';
import './themes.css';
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

if (globalThis.document?.readyState === 'loading') {
  globalThis.document.addEventListener(
    'DOMContentLoaded',
    () => mountThemesPage(),
    { once: true },
  );
} else {
  mountThemesPage();
}
