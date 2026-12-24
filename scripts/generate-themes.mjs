#!/usr/bin/env node
/**
 * VIGIL theme generator (fork addition).
 *
 * The app's stylesheets hard-code ~2,400 colors for its dark sci-fi look.
 * Rather than edit them (and conflict with every upstream merge), this
 * script reads the same stylesheets `style.css` loads and writes
 * src/themes/generated/theme-variants.css with:
 *
 *   - a LIGHT variant: every color-bearing declaration re-emitted under
 *     :root[data-theme="light"], its colors' lightness flipped while hue is
 *     kept (dark glass → light glass, white text → dark text, the accent stays
 *     its hue but darkens enough to read on light surfaces);
 *   - an ACCENT variant: declarations that use the cyan accent family,
 *     re-emitted with those colors on hsl(var(--vigil-accent-hue) …), active
 *     while the root has data-accent — so any hue works, for both themes;
 *   - a CONSOLE look (the default, data-look="console"): the analyst-console
 *     palette. Neon glows become plain shadows, the accent family becomes a
 *     calmer accent on --vigil-accent-hue, status colors lose some saturation,
 *     near-black surfaces turn a cool graphite, and large corner radii shrink
 *     to a few pixels, and very wide letter-spacing tightens. data-look="neon" keeps the stylesheets' own look.
 *     Hand-written console touches live in src/themes/console.css.
 *
 * Re-run after pulling upstream changes to the stylesheets:
 *   npm run themes
 * Check mode (fails when the generated file is stale): npm run themes -- --check
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'style.css');
const OUT = path.join(ROOT, 'src/themes/generated/theme-variants.css');

/** Hue window that counts as the app's cyan accent family. */
const ACCENT_HUE_MIN = 172;
const ACCENT_HUE_MAX = 206;
const ACCENT_MIN_SAT = 0.4;

// ── Colors ────────────────────────────────────────────────────────────────

const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
const COLOR_RE =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\([^()]*\)|\b(?:white|black)\b/g;

function parseColor(text) {
  const lower = text.toLowerCase();
  if (NAMED[lower]) return [...NAMED[lower]];
  if (lower.startsWith('#')) {
    let hex = lower.slice(1);
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
    const n = (i) => parseInt(hex.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), hex.length === 8 ? n(6) / 255 : 1];
  }
  const inner = lower.replace(/^rgba?\(/, '').replace(/\)$/, '');
  // Both "r, g, b, a" and "r g b / a".
  const parts = inner.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const channel = (p) =>
    p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p);
  const alpha =
    parts[3] === undefined
      ? 1
      : parts[3].endsWith('%')
        ? parseFloat(parts[3]) / 100
        : parseFloat(parts[3]);
  const rgb = parts.slice(0, 3).map(channel);
  if (rgb.some(Number.isNaN) || Number.isNaN(alpha)) return null;
  return [...rgb, alpha];
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t) => {
    t = (t + 1) % 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255];
}

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const fmt = ([r, g, b, a]) => {
  const c = (v) => Math.round(clamp(v, 0, 255));
  const alpha = Math.round(clamp(a) * 1000) / 1000;
  return alpha === 1
    ? `rgb(${c(r)}, ${c(g)}, ${c(b)})`
    : `rgba(${c(r)}, ${c(g)}, ${c(b)}, ${alpha})`;
};

// Custom properties named for a shadow hold shadows too (--glass-shadow…).
const SHADOW_PROPS =
  /^(box-shadow|text-shadow|filter|-webkit-filter|--[\w-]*shadow[\w-]*)$/;

/** The light-theme counterpart of one color, given the property it paints. */
function lightColor([r, g, b, a], prop) {
  const [h, s, l] = rgbToHsl(r, g, b);
  if (SHADOW_PROPS.test(prop)) {
    // Shadows stay shadows: soft and dark. Colored glows keep their hue.
    if (s >= 0.35 && l > 0.2)
      return [...hslToRgb(h, s, Math.min(l, 0.5)), a * 0.45];
    return [0, 0, 0, a * (l < 0.3 ? 0.3 : 0.16)];
  }
  let nl,
    ns = s;
  if (s < 0.25) {
    nl = 1 - l; // Neutrals flip: dark glass → light glass, light text → dark text.
  } else if (l > 0.42) {
    nl = clamp(0.42 - (l - 0.42) * 0.55, 0.22, 0.42); // Bright colors darken to stay readable.
  } else {
    nl = clamp(1 - l, 0.86, 0.97); // Dark tinted surfaces become pale tints.
    ns = s * 0.55;
  }
  return [...hslToRgb(h, ns, nl), a];
}

function isAccent([r, g, b]) {
  const [h, s] = rgbToHsl(r, g, b);
  return s >= ACCENT_MIN_SAT && h >= ACCENT_HUE_MIN && h <= ACCENT_HUE_MAX;
}

/** An accent-family color re-expressed on the accent hue variable. */
function onAccentHue([r, g, b, a]) {
  const [, s, l] = rgbToHsl(r, g, b);
  const pct = (v) => `${Math.round(v * 1000) / 10}%`;
  const alpha = Math.round(clamp(a) * 1000) / 1000;
  return `hsl(var(--vigil-accent-hue) ${pct(s)} ${pct(l)}${alpha === 1 ? '' : ` / ${alpha}`})`;
}

// ── Console look ──────────────────────────────────────────────────────────

/** The console accent's hue when no accent is picked (a calm signal blue). */
const CONSOLE_HUE = 208;

const hslText = (h, s, l, a) => {
  const pct = (v) => `${Math.round(v * 1000) / 10}%`;
  const alpha = Math.round(clamp(a) * 1000) / 1000;
  return `hsl(${h} ${pct(s)} ${pct(l)}${alpha === 1 ? '' : ` / ${alpha}`})`;
};

/**
 * An accent-family color as the console accent: less neon, same role. Dark
 * accent tones (text on an accent fill) and light-mode tints keep their
 * lightness; only the brightest dark-mode tones come down.
 */
function consoleAccent([r, g, b, a], light = false) {
  const [, s, l] = rgbToHsl(r, g, b);
  return hslText(
    `var(--vigil-accent-hue, ${CONSOLE_HUE})`,
    clamp(s * 0.62, 0.32, 0.6),
    light || l < 0.3 ? l : Math.min(l, 0.66),
    a,
  );
}

/** A colored glow: a plain dark shadow for boxes, nothing for text. */
function isGlow([r, g, b], prop) {
  if (!SHADOW_PROPS.test(prop)) return false;
  const [, s, l] = rgbToHsl(r, g, b);
  return s >= 0.35 && l > 0.2;
}
const unglow = ([, , , a], prop) =>
  prop === 'box-shadow' || prop.startsWith('--')
    ? [0, 0, 0, a * 0.35]
    : [0, 0, 0, 0];

/** The dark console counterpart of one color, or null to keep it. */
function consoleColor(color, prop) {
  if (isGlow(color, prop)) return unglow(color, prop);
  if (SHADOW_PROPS.test(prop)) return null;
  if (isAccent(color)) return consoleAccent(color);
  const [r, g, b, a] = color;
  const [h, s, l] = rgbToHsl(r, g, b);
  // Status colors (amber, red, green…) keep their meaning, calmer.
  if (s >= 0.25) return [...hslToRgb(h, s * 0.74, l), a];
  // Near-black surfaces take a cool graphite tint.
  if (l < 0.2)
    return [...hslToRgb(214, clamp(Math.max(s, 0.14), 0, 0.2), l), a];
  return null;
}

/** The light console's change to an already-light color, or null. */
function consoleLightColor(color, prop) {
  if (isGlow(color, prop)) return unglow(color, prop);
  if (!SHADOW_PROPS.test(prop) && isAccent(color))
    return consoleAccent(lightColor(color, prop), true);
  return null;
}

/** Big corner radii shrink to a few pixels; pills and circles stay. */
const RADIUS_PROPS =
  /^border(-(top|bottom)-(left|right)|-(start|end)-(start|end))?-radius$/;
function consoleRadius(value) {
  let found = false;
  const out = value.replace(/(-?\d*\.?\d+)(px|rem)\b/g, (match, num, unit) => {
    const px = unit === 'rem' ? Number(num) * 16 : Number(num);
    if (!(px > 4) || px >= 99) return match;
    found = true;
    return `${Math.min(6, Math.round(4 + (px - 4) * 0.15))}px`;
  });
  return found ? out : value;
}

/** Very wide letter-spacing (the neon HUD's) tightens toward 0.1em. */
function consoleTracking(value) {
  const m = /^(-?\d*\.?\d+)(em|rem|px)$/.exec(value.trim());
  if (!m) return value;
  const v = Number(m[1]);
  const [limit, keep] = m[2] === 'px' ? [2, 0.3] : [0.12, 0.35];
  if (!(v > limit)) return value;
  const next = Math.round((limit + (v - limit) * keep) * 100) / 100;
  return `${next}${m[2]}`;
}

/** Rewrites every color in a value; returns null when it has none. */
function mapColors(value, fn) {
  let found = false;
  const out = value.replace(COLOR_RE, (match) => {
    const color = parseColor(match);
    if (!color) return match;
    const next = fn(color);
    if (!next) return match;
    found = true;
    return typeof next === 'string' ? next : fmt(next);
  });
  return found ? out : null;
}

// ── Stylesheets ───────────────────────────────────────────────────────────

const COLOR_PROPS =
  /^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|column-rule(-color)?|text-decoration(-color)?|text-emphasis(-color)?|filter|-webkit-filter|scrollbar-color|color-scheme|-webkit-text-fill-color|-webkit-text-stroke(-color)?|--[\w-]+)$/;

function loadSheet(file, seen = new Set()) {
  if (seen.has(file)) return [];
  seen.add(file);
  const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
  const sheets = [];
  root.walkAtRules('import', (rule) => {
    const target = rule.params
      .replace(/^url\(|\)$/g, '')
      .replace(/['"]/g, '')
      .trim();
    sheets.push(...loadSheet(path.resolve(path.dirname(file), target), seen));
    rule.remove();
  });
  sheets.push({ file, root });
  return sheets;
}

/** Scope one selector to a theme state on the root element. */
function scopeSelector(selector, attrs) {
  const sel = selector.trim();
  if (sel.startsWith(':root')) return `:root${attrs}${sel.slice(5)}`;
  if (/^html(?![\w-])/.test(sel)) return `html${attrs}${sel.slice(4)}`;
  return `:root${attrs} ${sel}`;
}

/**
 * A nested rule's full selectors (CSS nesting): each parent rule's selectors
 * combined with the child's, through `&` or as a descendant.
 */
function resolvedSelectors(rule) {
  let selectors = rule.selectors;
  for (let p = rule.parent; p && p.type !== 'root'; p = p.parent) {
    if (p.type !== 'rule') continue;
    const next = [];
    for (const parent of p.selectors) {
      for (const child of selectors) {
        next.push(
          child.includes('&')
            ? child.replaceAll('&', parent)
            : `${parent} ${child}`,
        );
      }
    }
    selectors = next;
  }
  return selectors;
}

function insideKeyframes(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true;
  }
  return false;
}

/** Wrap a rule clone in copies of its @media / @supports ancestors. */
function wrapInAncestors(rule, source) {
  let node = rule;
  for (let p = source.parent; p && p.type !== 'root'; p = p.parent) {
    if (p.type === 'atrule' && /^(media|supports|container)$/i.test(p.name)) {
      const wrapper = postcss.atRule({ name: p.name, params: p.params });
      wrapper.append(node);
      node = wrapper;
    }
  }
  return node;
}

/**
 * Builds one variant: for each rule, the declarations `pick` keeps (it returns
 * the new value, or null to drop the declaration).
 */
function buildVariant(sheets, attrs, pick) {
  const out = postcss.root();
  let count = 0;
  for (const { root } of sheets) {
    root.walkRules((rule) => {
      if (insideKeyframes(rule)) return;
      const decls = [];
      rule.each((node) => {
        if (node.type !== 'decl') return;
        const value = pick(node);
        if (value == null) return;
        decls.push(
          postcss.decl({ prop: node.prop, value, important: node.important }),
        );
      });
      if (!decls.length) return;
      const clone = postcss.rule({
        selector: resolvedSelectors(rule)
          .map((s) => scopeSelector(s, attrs))
          .join(',\n'),
      });
      clone.append(decls);
      out.append(wrapInAncestors(clone, rule));
      count += decls.length;
    });
  }
  return { css: out.toString(), count };
}

function generate() {
  const sheets = loadSheet(ENTRY);

  // Light: every color-bearing declaration, so the cascade between them holds
  // (a later rule that clears a background still clears the light one).
  const light = buildVariant(sheets, '[data-theme="light"]', (decl) => {
    if (!COLOR_PROPS.test(decl.prop)) return null;
    if (decl.prop === 'color-scheme')
      return decl.value.replace(/\bdark\b/, 'light');
    const mapped = mapColors(decl.value, (c) => lightColor(c, decl.prop));
    if (mapped) return mapped;
    return decl.prop.startsWith('--') ? null : decl.value;
  });

  // Accent: the cyan family re-expressed on --vigil-accent-hue, active only
  // while the root carries data-accent (the Themes page sets both).
  const accentPick = (toLight) => (decl) =>
    COLOR_PROPS.test(decl.prop)
      ? mapColors(decl.value, (c) =>
          isAccent(c)
            ? onAccentHue(toLight ? lightColor(c, decl.prop) : c)
            : null,
        )
      : null;
  const darkAccent = buildVariant(
    sheets,
    '[data-accent]:not([data-theme="light"])',
    accentPick(false),
  );
  const lightAccent = buildVariant(
    sheets,
    '[data-theme="light"][data-accent]',
    accentPick(true),
  );
  const accentParts = [
    `/* ── Accent (dark theme) ── */
${darkAccent.css}`,
    `/* ── Accent (light theme) ── */
${lightAccent.css}`,
  ];
  const accentCount = darkAccent.count + lightAccent.count;

  // Console look: every color-bearing declaration for dark (as for light, so
  // the cascade between rules holds), the accent family and glows for light,
  // and every corner radius and letter-spacing for both. Emitted after the accent variants so
  // the console accent wins while the console look is on.
  const consoleDark = buildVariant(
    sheets,
    '[data-look="console"]:not([data-theme="light"])',
    (decl) => {
      if (!COLOR_PROPS.test(decl.prop) || decl.prop === 'color-scheme')
        return null;
      const mapped = mapColors(decl.value, (c) => consoleColor(c, decl.prop));
      if (mapped) return mapped;
      return decl.prop.startsWith('--') ? null : decl.value;
    },
  );
  const consoleLight = buildVariant(
    sheets,
    '[data-theme="light"][data-look="console"]',
    (decl) =>
      COLOR_PROPS.test(decl.prop)
        ? mapColors(decl.value, (c) => consoleLightColor(c, decl.prop))
        : null,
  );
  const consoleShape = buildVariant(sheets, '[data-look="console"]', (decl) =>
    RADIUS_PROPS.test(decl.prop)
      ? consoleRadius(decl.value)
      : decl.prop === 'letter-spacing'
        ? consoleTracking(decl.value)
        : null,
  );
  const consoleCount =
    consoleDark.count + consoleLight.count + consoleShape.count;

  const header = `/* GENERATED by scripts/generate-themes.mjs — do not edit by hand.
   Re-run \`npm run themes\` after the stylesheets change.
   Light declarations: ${light.count}. Accent declarations: ${accentCount}.
   Console declarations: ${consoleCount}. */\n`;
  const consoleParts = [
    `/* ── Console look (dark) ── */
${consoleDark.css}`,
    `/* ── Console look (light) ── */
${consoleLight.css}`,
    `/* ── Console look (corners and letter-spacing) ── */
${consoleShape.css}`,
  ];
  return {
    css: `${header}\n${light.css}\n\n${accentParts.join('\n\n')}\n\n${consoleParts.join('\n\n')}\n`,
    light: light.count,
    accent: accentCount,
    console: consoleCount,
  };
}

const result = generate();
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(OUT, 'utf8');
  } catch {}
  if (current !== result.css) {
    console.error('theme-variants.css is stale: run `npm run themes`.');
    process.exit(1);
  }
  console.log('theme-variants.css is up to date.');
} else {
  mkdirSync(path.dirname(OUT), { recursive: true });
  writeFileSync(OUT, result.css);
  console.log(
    `Wrote ${path.relative(ROOT, OUT)}: ${result.light} light, ${result.accent} accent, ${result.console} console declarations, ${(result.css.length / 1024).toFixed(0)} KB.`,
  );
}
