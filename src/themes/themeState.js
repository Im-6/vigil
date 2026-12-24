/**
 * VIGIL theme state (fork addition): look, light/dark mode, accent hue, the
 * interface + data fonts and the status banner. Stored in localStorage and
 * applied to <html>:
 *
 *   data-look="console"    → the generated console look (theme-variants.css)
 *                            and src/themes/console.css; "neon" keeps the
 *                            stylesheets' own sci-fi look
 *   data-banner            → the console's status banner (console.css)
 *   data-theme="light"     → the generated light variant (theme-variants.css)
 *   data-accent + --vigil-accent-hue → the generated accent variant
 *   --font-sans / --font-mono        → every component's font (foundation.css
 *                                      reads both variables)
 */
import { browserStorage } from '../browserStorage.js';

const STORAGE_KEY = 'vigil.theme.v1';
const CHANGE_EVENT = 'vigil:theme-change';
export const OPEN_EVENT = 'vigil:open-themes';

/** Looks: the analyst console (default) or the original neon HUD. */
export const LOOKS = Object.freeze([
  {
    id: 'console',
    label: 'Console', // i18n-ignore: Themes page is English-only for now
    note: 'Default · calm, dense, analyst workstation', // i18n-ignore: Themes page is English-only for now
  },
  {
    id: 'neon',
    label: 'Neon HUD', // i18n-ignore: Themes page is English-only for now
    note: 'The original glowing sci-fi look', // i18n-ignore: Themes page is English-only for now
  },
]);

export const MODES = Object.freeze([
  { id: 'dark', label: 'Dark', icon: 'dark_mode' }, // i18n-ignore: Themes page is English-only for now
  { id: 'light', label: 'Light', icon: 'light_mode' }, // i18n-ignore: Themes page is English-only for now
  { id: 'system', label: 'System', icon: 'tune' }, // i18n-ignore: Themes page is English-only for now
]);

/**
 * Accent presets; `hue: null` is the stylesheet's own cyan (hue 190 on the
 * console look, which recolors the accent family itself).
 */
export const ACCENTS = Object.freeze([
  { id: 'signal', label: 'Signal', hue: 208, swatch: 'hsl(208 52% 56%)' }, // i18n-ignore: Themes page is English-only for now
  { id: 'cyan', label: 'Cyan', hue: null, swatch: '#00d4ff' }, // i18n-ignore: Themes page is English-only for now
  { id: 'emerald', label: 'Emerald', hue: 152, swatch: 'hsl(152 85% 45%)' }, // i18n-ignore: Themes page is English-only for now
  { id: 'amber', label: 'Amber', hue: 38, swatch: 'hsl(38 95% 52%)' }, // i18n-ignore: Themes page is English-only for now
  { id: 'violet', label: 'Violet', hue: 262, swatch: 'hsl(262 85% 66%)' }, // i18n-ignore: Themes page is English-only for now
  { id: 'rose', label: 'Rose', hue: 345, swatch: 'hsl(345 85% 60%)' }, // i18n-ignore: Themes page is English-only for now
  { id: 'custom', label: 'Custom', hue: 'custom', swatch: null }, // i18n-ignore: Themes page is English-only for now
]);

/** Interface fonts. All are bundled with the app (see ./fonts.js). */
export const SANS_FONTS = Object.freeze([
  {
    id: 'inter',
    label: 'Inter', // i18n-ignore: font name
    note: 'Neutral, highly legible',
    stack:
      "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
  },
  {
    id: 'ibm-plex-sans',
    label: 'IBM Plex Sans', // i18n-ignore: font name
    note: 'Default · engineered, technical',
    stack: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  },
  {
    id: 'manrope',
    label: 'Manrope', // i18n-ignore: font name
    note: 'Modern geometric',
    stack: "'Manrope Variable', 'Manrope', -apple-system, sans-serif",
  },
  {
    id: 'source-sans-3',
    label: 'Source Sans 3', // i18n-ignore: font name
    note: 'Clean, readable UI type',
    stack:
      "'Source Sans 3 Variable', 'Source Sans 3', -apple-system, sans-serif",
  },
  {
    id: 'space-grotesk',
    label: 'Space Grotesk', // i18n-ignore: font name
    note: 'Futuristic, distinctive',
    stack:
      "'Space Grotesk Variable', 'Space Grotesk', -apple-system, sans-serif",
  },
]);

/** Data / HUD fonts (monospace). */
export const MONO_FONTS = Object.freeze([
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono', // i18n-ignore: font name
    note: 'Crisp HUD readouts',
    stack: "'JetBrains Mono Variable', 'JetBrains Mono', 'SF Mono', monospace",
  },
  {
    id: 'ibm-plex-mono',
    label: 'IBM Plex Mono', // i18n-ignore: font name
    note: 'Default · pairs with Plex Sans',
    stack: "'IBM Plex Mono', 'SF Mono', monospace",
  },
  {
    id: 'fira-code',
    label: 'Fira Code', // i18n-ignore: font name
    note: 'Developer favourite',
    stack: "'Fira Code Variable', 'Fira Code', 'SF Mono', monospace",
  },
  {
    id: 'source-code-pro',
    label: 'Source Code Pro', // i18n-ignore: font name
    note: 'Calm and even',
    stack:
      "'Source Code Pro Variable', 'Source Code Pro', 'SF Mono', monospace",
  },
]);

export const DEFAULTS = Object.freeze({
  look: 'console',
  mode: 'dark',
  accent: 'signal',
  hue: 208,
  sans: 'ibm-plex-sans',
  mono: 'ibm-plex-mono',
  banner: true,
});

/** The console accent's hue for the stylesheet's own cyan. */
const CONSOLE_CYAN_HUE = 190;

const byId = (list, id) => list.find((item) => item.id === id);

/** A stored value made safe: unknown fields fall back to the defaults. */
export function normalize(raw) {
  const state = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return state;
  if (byId(LOOKS, raw.look)) state.look = raw.look;
  if (byId(MODES, raw.mode)) state.mode = raw.mode;
  if (byId(ACCENTS, raw.accent)) state.accent = raw.accent;
  const hue = Number(raw.hue);
  if (Number.isFinite(hue)) state.hue = Math.round(((hue % 360) + 360) % 360);
  if (byId(SANS_FONTS, raw.sans)) state.sans = raw.sans;
  if (byId(MONO_FONTS, raw.mono)) state.mono = raw.mono;
  if (typeof raw.banner === 'boolean') state.banner = raw.banner;
  return state;
}

export function loadTheme(storage = browserStorage()) {
  try {
    return normalize(JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveTheme(state, storage = browserStorage()) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(normalize(state)));
  } catch {
    // Private mode or a full quota: the theme still applies for this visit.
  }
}

/** The mode actually shown: "system" follows the device setting. */
export function resolvedMode(
  state,
  matchMedia = globalThis.matchMedia?.bind(globalThis),
) {
  if (state.mode !== 'system') return state.mode;
  return matchMedia?.('(prefers-color-scheme: light)')?.matches
    ? 'light'
    : 'dark';
}

/** The accent hue in effect, or null for the stylesheet's own cyan. */
export function accentHue(state) {
  const accent = byId(ACCENTS, state.accent);
  if (!accent || accent.hue === null) return null;
  return accent.hue === 'custom' ? state.hue : accent.hue;
}

/** Puts a theme on the page's root element. */
export function applyTheme(state, doc = globalThis.document, matchMedia) {
  const root = doc?.documentElement;
  if (!root) return;
  const mode = resolvedMode(state, matchMedia);
  if (mode === 'light') root.setAttribute('data-theme', 'light');
  else root.removeAttribute('data-theme');
  root.style.colorScheme = mode;

  const look = byId(LOOKS, state.look) ? state.look : DEFAULTS.look;
  root.setAttribute('data-look', look);
  if (look === 'console' && state.banner !== false)
    root.setAttribute('data-banner', '');
  else root.removeAttribute('data-banner');

  const hue = accentHue(state);
  if (hue === null) {
    root.removeAttribute('data-accent');
    // The console look draws its accent on the hue variable even for cyan.
    if (look === 'console')
      root.style.setProperty('--vigil-accent-hue', String(CONSOLE_CYAN_HUE));
    else root.style.removeProperty('--vigil-accent-hue');
  } else {
    root.setAttribute('data-accent', state.accent);
    root.style.setProperty('--vigil-accent-hue', String(hue));
  }

  root.style.setProperty('--font-sans', byId(SANS_FONTS, state.sans).stack);
  root.style.setProperty('--font-mono', byId(MONO_FONTS, state.mono).stack);

  const meta = doc.querySelector('meta[name="theme-color"]');
  meta?.setAttribute(
    'content',
    mode === 'light' ? '#f0f0f5' : look === 'console' ? '#07090c' : '#0a0a0f',
  );
}

/** Saves, applies and announces a new theme. */
export function setTheme(state, { doc = globalThis.document, storage } = {}) {
  const next = normalize(state);
  saveTheme(next, storage);
  const root = doc?.documentElement;
  if (root) {
    // A short cross-fade between themes; off again once it has played.
    root.classList.add('vigil-theme-animating');
    clearTimeout(setTheme.fade);
    setTheme.fade = setTimeout(
      () => root.classList.remove('vigil-theme-animating'),
      260,
    );
  }
  applyTheme(next, doc);
  globalThis.dispatchEvent?.(new CustomEvent(CHANGE_EVENT, { detail: next }));
  return next;
}

/**
 * Applies the saved theme now and keeps "system" in step with the device.
 * Call once, as early as possible, so the page never flashes the wrong mode.
 */
export function startTheme({
  doc = globalThis.document,
  matchMedia = globalThis.matchMedia?.bind(globalThis),
} = {}) {
  applyTheme(loadTheme(), doc, matchMedia);
  const query = matchMedia?.('(prefers-color-scheme: light)');
  query?.addEventListener?.('change', () => {
    const state = loadTheme();
    if (state.mode === 'system') applyTheme(state, doc, matchMedia);
  });
}

export function openThemes() {
  globalThis.dispatchEvent?.(new CustomEvent(OPEN_EVENT));
}
