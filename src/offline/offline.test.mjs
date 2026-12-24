import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { setOffline, withoutOfflineMap } from './state.js';
import { createDefaultMapSources } from '../maps/defaultSources.js';
import { MAP_STACKS } from '../maps/catalog.js';

const BOOT = readFileSync(
  new URL('../../public/vigil-offline-boot.js', import.meta.url),
  'utf8',
);

/** Runs the boot script in a fake page; returns what it installed. */
function boot({ stored = null, search = '' } = {}) {
  const store = new Map(stored === null ? [] : [['vigil.offline', stored]]);
  const appended = [];
  const listeners = {};
  const nativeCalls = [];
  const head = { appendChild: (node) => appended.push(node) };
  const template = {
    content: { cloneNode: () => ({ kind: 'online-fonts' }) },
  };
  class FakeXHR {
    open(method, url) {
      this.url = url;
    }
    send() {
      nativeCalls.push(`xhr ${this.url}`);
    }
    dispatchEvent() {}
  }
  class FakeSocket {
    constructor(url) {
      nativeCalls.push(`socket ${url}`);
    }
  }
  const window = {
    fetch: (url) => {
      nativeCalls.push(`fetch ${url}`);
      return Promise.resolve('ok');
    },
    XMLHttpRequest: FakeXHR,
    WebSocket: FakeSocket,
    EventSource: FakeSocket,
    dispatchEvent: () => true,
  };
  const context = {
    window,
    location: {
      href: `https://vigil.test/${search}`,
      origin: 'https://vigil.test',
      search,
    },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    navigator: {},
    document: {
      head,
      documentElement: { setAttribute: () => {} },
      createElement: () => ({}),
      getElementById: (id) => (id === 'vigil-online-head' ? template : null),
      addEventListener: (type, fn) => (listeners[type] = fn),
    },
    URL,
    URLSearchParams,
    Promise,
    TypeError,
    DOMException,
    ProgressEvent: class {},
    CustomEvent: class {},
    setTimeout,
  };
  vm.runInNewContext(BOOT, context);
  return { window, appended, store, nativeCalls };
}

test('online: the held font links are added and nothing is wrapped', async () => {
  const page = boot();
  assert.deepEqual(page.appended, [{ kind: 'online-fonts' }]);
  assert.equal(page.window.__vigilOffline, undefined);
  await page.window.fetch('https://example.com/x');
  assert.deepEqual(page.nativeCalls, ['fetch https://example.com/x']);
});

test('offline: a same-origin-only policy goes in before anything else', () => {
  const page = boot({ stored: '1' });
  const [meta] = page.appended;
  assert.equal(meta.httpEquiv, 'Content-Security-Policy');
  assert.match(meta.content, /default-src 'self'/);
  assert.match(meta.content, /connect-src 'self' blob: data:/);
  assert.doesNotMatch(meta.content, /https:/);
  assert.equal(page.appended.length, 1, 'the online font links are not added');
});

test('offline: external hosts and provider proxies are refused, local data is not', async () => {
  const page = boot({ stored: '1' });
  const { fetch, WebSocket, XMLHttpRequest } = page.window;
  await assert.rejects(
    fetch('https://services.arcgisonline.com/tile'),
    /Offline mode/,
  );
  await assert.rejects(fetch('/api/flights?lat=1'), /Offline mode/);
  assert.equal(
    await fetch('/cesium/Assets/Textures/NaturalEarthII/0/0/0.jpg'),
    'ok',
  );
  assert.equal(await fetch('/api/local-receivers/aircraft'), 'ok');
  assert.throws(
    () => new WebSocket('wss://vigil.test/api/realtime'),
    /blocked/,
  );
  const xhr = new XMLHttpRequest();
  xhr.open('GET', 'https://terrain.reearth.land/layer.json');
  xhr.send();
  assert.equal(page.window.__vigilOffline.blocked, 4);
  assert.deepEqual(page.nativeCalls, [
    'fetch /cesium/Assets/Textures/NaturalEarthII/0/0/0.jpg',
    'fetch /api/local-receivers/aircraft',
  ]);
});

test('offline: provider proxies are refused in every spelling the server routes', async () => {
  const page = boot({ stored: '1' });
  const { fetch } = page.window;
  for (const url of [
    '/API/flights',
    '/Api/vessels',
    '/api',
    '/api.json',
    'https://vigil.test/aPi/military',
    '/x/../api/flights',
    '/api/local-receivers-elsewhere/aircraft',
    '/API/Local-Receivers-x',
  ])
    await assert.rejects(fetch(url), /Offline mode/, url);
  // Local receivers stay open in any case; other same-origin paths too.
  assert.equal(await fetch('/API/local-receivers/aircraft'), 'ok');
  assert.equal(await fetch('/api/local-receivers'), 'ok');
  assert.equal(await fetch('/apiary/notes.json'), 'ok');
  assert.equal(await fetch('/assets/app-12345678.js'), 'ok');
});

test('?offline=1 and ?offline=0 switch the stored mode', () => {
  assert.equal(boot({ search: '?offline=1' }).store.get('vigil.offline'), '1');
  assert.equal(
    boot({ stored: '1', search: '?offline=0' }).store.has('vigil.offline'),
    false,
  );
});

test('going online drops only the offline map from the view hash', () => {
  assert.equal(withoutOfflineMap('#lat=1&map=offline&l=f'), '#lat=1&l=f');
  assert.equal(withoutOfflineMap('#map=offline'), '');
  assert.equal(withoutOfflineMap('#map=osm'), '#map=osm');
  assert.equal(withoutOfflineMap(''), '');
});

test('setOffline stores the choice and reloads', () => {
  const store = new Map();
  const storage = {
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  let reloads = 0;
  setOffline(true, { storage, reload: () => reloads++ });
  assert.equal(store.get('vigil.offline'), '1');
  setOffline(false, { storage, reload: () => reloads++ });
  assert.equal(store.has('vigil.offline'), false);
  assert.equal(reloads, 2);
});

test('offline map sources: only the bundled imagery, on the bare ellipsoid', () => {
  const engine = {
    imagery: { naturalEarth: () => 'ne', esri: () => 'esri', osm: () => 'osm' },
    terrain: { ellipsoid: () => 'flat', keyless: () => 'keyless' },
  };
  const offline = createDefaultMapSources({ engine, offline: true });
  assert.equal(offline.defaultId, 'offline');
  const byId = new Map(offline.sources.map((s) => [s.descriptor.id, s]));
  assert.equal(byId.get('offline').available, true);
  assert.equal(byId.get('offline').imagery(), 'ne');
  assert.equal(byId.get('offline').terrain.create(), 'flat');
  for (const id of ['photoreal', 'esri-imagery', 'osm'])
    assert.equal(byId.get(id).available, false, id);

  const online = createDefaultMapSources({ engine, offline: false });
  assert.equal(online.defaultId, 'esri-imagery');
  const esri = online.sources.find((s) => s.descriptor.id === 'esri-imagery');
  assert.equal(esri.available, true);
  // Registered beyond MAP_STACKS: voice, tray and share format are untouched.
  assert.equal(
    MAP_STACKS.some((s) => s.id === 'offline'),
    false,
  );
  assert.ok(online.sources.some((s) => s.descriptor.id === 'offline'));
});

test('offline: switching on a networked layer is refused, local ones are not', async () => {
  const { offlineLayerGuard, installOfflineLayerGuard } =
    await import('./layerGuard.js');
  const offline = offlineLayerGuard({ offline: () => true });
  const online = offlineLayerGuard({ offline: () => false });
  assert.match(offline({ layerId: 'flights', enabled: true }), /offline/i);
  assert.equal(offline({ layerId: 'local-adsb', enabled: true }), null);
  assert.equal(offline({ layerId: 'flights', enabled: false }), null);
  assert.equal(online({ layerId: 'flights', enabled: true }), null);
  let added = null;
  const remove = installOfflineLayerGuard(
    { addVisibilityGuard: (fn) => ((added = fn), () => (added = null)) },
    { offline: () => true },
  );
  assert.equal(typeof added, 'function');
  remove();
  assert.equal(added, null);
  assert.equal(typeof installOfflineLayerGuard(null), 'function');
});
