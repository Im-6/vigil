import { describeError } from './errors.js';
import { msg, t } from '../i18n/index.js';

/**
 * What the loading screen shows when VIGIL cannot start.
 *
 * Most failures are the browser's: no WebGL, WebGL switched off, a GPU on a
 * blocklist, a context the driver refused, or too many 3D tabs open. Cesium
 * reports those as "The browser supports WebGL, but initialization failed",
 * which tells a visitor nothing they can act on. So the screen says what
 * happened in plain words, lists what to try, offers Try again, and keeps the
 * raw message behind "Technical details" for a bug report.
 *
 * Everything is built with textContent: an error message is never markup.
 */

/** Words that mark a graphics failure in Cesium's and browsers' messages. */
const GRAPHICS_ERROR =
  /\bwebgl\b|\bgpu\b|graphics|rendering context|getcontext/i;

/**
 * Whether this browser can create a WebGL context at all. A context made only
 * to ask is released straight away: browsers cap live contexts.
 * @param {Document} [doc]
 * @returns {boolean|null} null when the page cannot tell (no DOM).
 */
export function probeWebGL(doc = globalThis.document) {
  const canvas = doc?.createElement?.('canvas');
  if (!canvas?.getContext) return null;
  let gl = null;
  try {
    gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
  } catch {
    gl = null;
  }
  if (!gl) return false;
  gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
  return true;
}

/**
 * `graphics` when the globe could not get 3D graphics, `general` otherwise.
 * @param {*} error What the start threw.
 * @param {{webgl?: boolean|null}} [probe] probeWebGL's answer.
 * @returns {'graphics'|'general'}
 */
export function classifyStartupFailure(error, { webgl = null } = {}) {
  if (webgl === false) return 'graphics';
  return GRAPHICS_ERROR.test(describeError(error)) ? 'graphics' : 'general';
}

const COPY = Object.freeze({
  graphics: Object.freeze({
    title: msg("VIGIL couldn't start the 3D globe"),
    lead: msg(
      "Your browser didn't let VIGIL use 3D graphics (WebGL), which the globe needs.",
    ),
    steps: Object.freeze([
      msg(
        "Turn on hardware acceleration in your browser's settings, then restart the browser.",
      ),
      msg('Close other tabs that show 3D maps or games, then try again.'),
      msg(
        'Update your browser and graphics drivers, or open VIGIL in another browser.',
      ),
    ]),
  }),
  general: Object.freeze({
    title: msg("VIGIL couldn't start"),
    lead: msg(
      'Something went wrong while loading. Trying again usually fixes it.',
    ),
    steps: Object.freeze([]),
  }),
});

/**
 * The words for a failure kind, as message ids (translate with t()).
 * @param {'graphics'|'general'} kind
 */
export function startupFailureCopy(kind) {
  return COPY[kind] ?? COPY.general;
}

/**
 * Replace the loading screen's spinner text with the failure screen.
 * @param {*} error What the start threw.
 * @param {{
 *   document?: Document,
 *   reload?: () => void,
 *   webgl?: boolean|null,
 * }} [options]
 * @returns {HTMLElement|null} The panel, or null without a loading screen.
 */
export function showStartupFailure(
  error,
  {
    document: doc = globalThis.document,
    reload = () => globalThis.location?.reload(),
    webgl = probeWebGL(doc),
  } = {},
) {
  const screen = doc?.getElementById?.('loading-screen');
  const content = screen?.querySelector('.loader-content');
  if (!content) return null;
  const kind = classifyStartupFailure(error, { webgl });
  const copy = startupFailureCopy(kind);
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  content.querySelector('.startup-failure')?.remove();
  const status = content.querySelector('.loader-status');
  if (status) status.hidden = true;
  screen.classList.add('startup-failed');
  // The logo stops pulsing: nothing is loading any more.
  screen.dataset.startupFailure = kind;

  const panel = el('section', 'startup-failure');
  panel.setAttribute('role', 'alert');
  panel.setAttribute('aria-labelledby', 'startup-failure-title');
  const title = el('h3', 'startup-failure-title', t(copy.title));
  title.id = 'startup-failure-title';
  panel.append(title, el('p', 'startup-failure-lead', t(copy.lead)));
  if (copy.steps.length) {
    const list = el('ul', 'startup-failure-steps');
    for (const step of copy.steps) list.append(el('li', '', t(step)));
    panel.append(list);
  }
  const retry = el('button', 'startup-failure-retry', t('Try again'));
  retry.type = 'button';
  retry.addEventListener('click', () => reload());
  panel.append(retry);

  const details = el('details', 'startup-failure-details');
  details.append(
    el('summary', '', t('Technical details')),
    el('code', '', describeError(error)),
  );
  panel.append(details);
  content.append(panel);
  retry.focus?.({ preventScroll: true });
  return panel;
}
