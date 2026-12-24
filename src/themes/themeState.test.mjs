import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  ACCENTS,
  DEFAULTS,
  LOOKS,
  MONO_FONTS,
  SANS_FONTS,
  accentHue,
  applyTheme,
  loadTheme,
  normalize,
  resolvedMode,
  saveTheme,
} from './themeState.js';

function fakeStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
}

function fakeDocument() {
  const attrs = new Map();
  const props = new Map();
  const meta = { content: '', setAttribute: (_, v) => (meta.content = v) };
  return {
    meta,
    attrs,
    props,
    documentElement: {
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
      style: {
        colorScheme: '',
        setProperty: (k, v) => props.set(k, v),
        removeProperty: (k) => props.delete(k),
      },
    },
    querySelector: () => meta,
  };
}

test('unknown or missing stored values fall back to the defaults', () => {
  assert.deepEqual(normalize(null), DEFAULTS);
  assert.deepEqual(
    normalize({ mode: 'neon', sans: 'comic-sans', hue: 'x' }),
    DEFAULTS,
  );
  assert.equal(normalize({ hue: 400 }).hue, 40);
  assert.equal(normalize({ hue: -30 }).hue, 330);
});

test('a saved theme round-trips through storage', () => {
  const storage = fakeStorage();
  saveTheme(
    { mode: 'light', accent: 'violet', sans: 'manrope', mono: 'fira-code' },
    storage,
  );
  assert.deepEqual(loadTheme(storage), {
    ...DEFAULTS,
    mode: 'light',
    accent: 'violet',
    sans: 'manrope',
    mono: 'fira-code',
  });
});

test('system mode follows the device color scheme', () => {
  const light = () => ({ matches: true });
  const dark = () => ({ matches: false });
  assert.equal(resolvedMode({ mode: 'system' }, light), 'light');
  assert.equal(resolvedMode({ mode: 'system' }, dark), 'dark');
  assert.equal(resolvedMode({ mode: 'dark' }, light), 'dark');
});

test('cyan is the stylesheet accent; presets and custom set a hue', () => {
  assert.equal(accentHue({ accent: 'cyan' }), null);
  assert.equal(accentHue({ accent: 'signal' }), 208);
  assert.equal(accentHue({ accent: 'violet' }), 262);
  assert.equal(accentHue({ accent: 'custom', hue: 77 }), 77);
});

test('applying a theme sets the root attributes and font variables', () => {
  const doc = fakeDocument();
  applyTheme(
    { ...DEFAULTS, mode: 'light', accent: 'rose', sans: 'ibm-plex-sans' },
    doc,
  );
  assert.equal(doc.attrs.get('data-theme'), 'light');
  assert.equal(doc.attrs.get('data-accent'), 'rose');
  assert.equal(doc.props.get('--vigil-accent-hue'), '345');
  assert.match(doc.props.get('--font-sans'), /IBM Plex Sans/);
  assert.match(doc.props.get('--font-mono'), /IBM Plex Mono/);
  assert.equal(doc.meta.content, '#f0f0f5');

  applyTheme({ ...DEFAULTS, look: 'neon', accent: 'cyan' }, doc);
  assert.equal(doc.attrs.has('data-theme'), false);
  assert.equal(doc.attrs.has('data-accent'), false);
  assert.equal(doc.props.has('--vigil-accent-hue'), false);
  assert.equal(doc.attrs.get('data-look'), 'neon');
  assert.equal(doc.attrs.has('data-banner'), false);
  assert.equal(doc.meta.content, '#0a0a0f');
});

test('the console look is the default, with the signal accent and Plex fonts', () => {
  assert.equal(DEFAULTS.look, 'console');
  assert.equal(DEFAULTS.accent, 'signal');
  assert.equal(DEFAULTS.banner, true);
  assert.ok(LOOKS.some((look) => look.id === 'neon'));
  assert.ok(ACCENTS.some((accent) => accent.id === 'cyan'));

  const doc = fakeDocument();
  applyTheme({ ...DEFAULTS }, doc);
  assert.equal(doc.attrs.get('data-look'), 'console');
  assert.equal(doc.attrs.get('data-banner'), '');
  assert.equal(doc.attrs.get('data-accent'), 'signal');
  assert.equal(doc.props.get('--vigil-accent-hue'), '208');
  assert.match(doc.props.get('--font-sans'), /IBM Plex Sans/);
  assert.match(doc.props.get('--font-mono'), /IBM Plex Mono/);
  assert.equal(doc.meta.content, '#07090c');
});

test('the console look keeps cyan on the hue variable and can hide the banner', () => {
  const doc = fakeDocument();
  applyTheme({ ...DEFAULTS, accent: 'cyan', banner: false }, doc);
  assert.equal(doc.attrs.has('data-accent'), false);
  assert.equal(doc.props.get('--vigil-accent-hue'), '190');
  assert.equal(doc.attrs.has('data-banner'), false);
});

test('a theme saved before looks existed opens on the console look', () => {
  const storage = fakeStorage();
  storage.setItem(
    'vigil.theme.v1',
    JSON.stringify({ mode: 'dark', accent: 'cyan', sans: 'inter' }),
  );
  const state = loadTheme(storage);
  assert.equal(state.look, 'console');
  assert.equal(state.accent, 'cyan');
  assert.equal(state.sans, 'inter');
  assert.equal(normalize({ look: 'hologram', banner: 'yes' }).look, 'console');
  assert.equal(normalize({ banner: false }).banner, false);
});

test('offers at least four fonts beyond each default, all with fallbacks', () => {
  assert.ok(SANS_FONTS.length - 1 >= 4);
  assert.ok(MONO_FONTS.length >= 4);
  for (const font of [...SANS_FONTS, ...MONO_FONTS]) {
    assert.match(font.stack, /(sans-serif|monospace)$/);
  }
});

test('the generated theme stylesheet matches the current stylesheets', () => {
  const script = fileURLToPath(
    new URL('../../scripts/generate-themes.mjs', import.meta.url),
  );
  // Throws (exit 1) when theme-variants.css is stale: run `npm run themes`.
  execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' });
});
