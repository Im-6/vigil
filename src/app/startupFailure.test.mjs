import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import {
  classifyStartupFailure,
  probeWebGL,
  showStartupFailure,
  startupFailureCopy,
} from './startupFailure.js';

const INDEX_HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const LOADING_SCREEN = INDEX_HTML.match(
  /<div id="loading-screen">[\s\S]*?<\/div>\s*<\/div>/,
)[0];

// Cesium's own words when the browser has WebGL but will not hand it over.
const CESIUM_WEBGL_ERROR = new Error(
  'The browser supports WebGL, but initialization failed.',
);

function page() {
  const window = new Window({ url: 'https://vigil.example.org/' });
  window.document.body.innerHTML = LOADING_SCREEN;
  return window.document;
}

test('a WebGL failure reads as a graphics problem, anything else as general', () => {
  assert.equal(classifyStartupFailure(CESIUM_WEBGL_ERROR), 'graphics');
  assert.equal(
    classifyStartupFailure(new Error('Error creating WebGL context.')),
    'graphics',
  );
  assert.equal(
    classifyStartupFailure(new Error('GPU process was unable to boot')),
    'graphics',
  );
  assert.equal(
    classifyStartupFailure(new Error('Failed to fetch dynamically imported module')),
    'general',
  );
  assert.equal(
    classifyStartupFailure(new Error('network down'), { webgl: false }),
    'graphics',
    'a browser with no WebGL at all is a graphics failure, whatever was thrown',
  );
  assert.equal(classifyStartupFailure(undefined), 'general');
});

test('the graphics copy lists what to try, the general copy does not', () => {
  const graphics = startupFailureCopy('graphics');
  assert.match(graphics.title, /3D globe/);
  assert.match(graphics.lead, /WebGL/);
  assert.equal(graphics.steps.length, 3);
  assert.match(graphics.steps[0], /hardware acceleration/);
  const general = startupFailureCopy('general');
  assert.equal(general.steps.length, 0);
  assert.equal(startupFailureCopy('unknown'), general);
});

test('probeWebGL answers false without a context and releases one it made', () => {
  let lost = 0;
  const doc = (context) => ({
    createElement: () => ({ getContext: () => context }),
  });
  assert.equal(probeWebGL(doc(null)), false);
  const gl = {
    getExtension: (name) =>
      name === 'WEBGL_lose_context' ? { loseContext: () => lost++ } : null,
  };
  assert.equal(probeWebGL(doc(gl)), true);
  assert.equal(lost, 1, 'the test context is given back to the browser');
  assert.equal(
    probeWebGL({
      createElement: () => ({
        getContext: () => {
          throw new Error('blocked');
        },
      }),
    }),
    false,
  );
  assert.equal(probeWebGL(undefined), null);
});

test('the loading screen turns into a branded message with Try again', () => {
  const doc = page();
  let reloads = 0;
  const panel = showStartupFailure(CESIUM_WEBGL_ERROR, {
    document: doc,
    reload: () => reloads++,
    webgl: true,
  });
  assert.ok(panel, 'the panel goes on the loading screen');
  const screen = doc.getElementById('loading-screen');
  assert.ok(screen.classList.contains('startup-failed'));
  assert.equal(screen.dataset.startupFailure, 'graphics');
  assert.equal(panel.getAttribute('role'), 'alert');
  assert.equal(
    doc.getElementById('startup-failure-title').textContent,
    "VIGIL couldn't start the 3D globe",
  );
  assert.equal(panel.querySelectorAll('.startup-failure-steps li').length, 3);
  assert.equal(
    screen.querySelector('.loader-status').hidden,
    true,
    'the "Initializing" line no longer claims the world is loading',
  );
  assert.equal(
    panel.querySelector('.startup-failure-details code').textContent,
    CESIUM_WEBGL_ERROR.message,
    'the raw message stays available for a bug report',
  );
  panel.querySelector('.startup-failure-retry').click();
  assert.equal(reloads, 1);
});

test('an error message is shown as text, never as markup', () => {
  const doc = page();
  const panel = showStartupFailure(new Error('<img src=x onerror=alert(1)>'), {
    document: doc,
    reload: () => {},
    webgl: true,
  });
  assert.equal(panel.querySelector('img'), null);
  assert.match(
    panel.querySelector('.startup-failure-details code').textContent,
    /<img src=x/,
  );
  assert.equal(doc.getElementById('loading-screen').dataset.startupFailure, 'general');
  assert.equal(panel.querySelector('.startup-failure-steps'), null);
});

test('showing the failure twice leaves one panel', () => {
  const doc = page();
  const options = { document: doc, reload: () => {}, webgl: false };
  showStartupFailure(new Error('first'), options);
  showStartupFailure(new Error('second'), options);
  assert.equal(doc.querySelectorAll('.startup-failure').length, 1);
  assert.match(doc.querySelector('.startup-failure code').textContent, /second/);
});

test('without a loading screen nothing is shown and nothing throws', () => {
  const window = new Window();
  assert.equal(
    showStartupFailure(new Error('x'), { document: window.document, webgl: true }),
    null,
  );
  assert.equal(showStartupFailure(new Error('x'), { document: undefined }), null);
});
