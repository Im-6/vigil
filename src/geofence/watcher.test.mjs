import assert from 'node:assert/strict';
import test from 'node:test';
import {
  QUIET_AFTER_ALERT_MS,
  compileFence,
  createGeofenceWatcher,
  crossingMessages,
  insideFence,
  readContacts,
} from './watcher.js';
import { createGeofences } from './index.js';

// A 2°×2° square around (0, 0).
const SQUARE = {
  type: 'Polygon',
  coordinates: [
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ],
  ],
};
const contact = (id, lat, lon) => ({
  key: `flights:${id}`,
  id,
  label: id,
  kind: 'aircraft',
  lat,
  lon,
});

function harness(initial = []) {
  let list = initial;
  let clock = 0;
  const reported = [];
  const watcher = createGeofenceWatcher({
    contacts: () => list,
    onCrossings: (events) => reported.push(...events),
    now: () => clock,
    forgetAfterMs: 60_000,
  });
  return {
    watcher,
    reported,
    set: (next) => (list = next),
    advance: (ms) => (clock += ms),
  };
}

test('a point is inside a polygon but not its hole or bounding-box corner', () => {
  const holed = compileFence({
    type: 'Polygon',
    coordinates: [
      SQUARE.coordinates[0],
      [
        [-0.2, -0.2],
        [0.2, -0.2],
        [0.2, 0.2],
        [-0.2, 0.2],
        [-0.2, -0.2],
      ],
    ],
  });
  assert.equal(insideFence(holed, 0.5, 0.5), true);
  assert.equal(insideFence(holed, 0, 0), false, 'inside the hole');
  assert.equal(insideFence(holed, 5, 5), false);
  assert.equal(insideFence(holed, NaN, 0), false);
  assert.equal(compileFence({ type: 'LineString', coordinates: [] }), null);
});

test('arming takes a baseline: what is already inside does not alert', () => {
  const h = harness([contact('A', 0, 0), contact('B', 5, 5)]);
  assert.equal(h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE }), 1);
  assert.deepEqual(h.watcher.tick(), []);
});

test('entering and leaving each alert once', () => {
  const h = harness([contact('A', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.set([contact('A', 0.5, 0.5)]);
  assert.deepEqual(
    h.watcher.tick().map((e) => [e.type, e.contact.id, e.fenceName]),
    [['enter', 'A', 'Harbor']],
  );
  assert.deepEqual(h.watcher.tick(), [], 'staying inside is not news');
  h.advance(60_000);
  h.set([contact('A', 3, 3)]);
  assert.deepEqual(
    h.watcher.tick().map((e) => [e.type, e.contact.id]),
    [['leave', 'A']],
  );
  assert.equal(h.reported.length, 2);
});

test('a contact flickering on the edge alerts once, then reports where it settled', () => {
  const h = harness([contact('A', 0, 1.5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  const flips = [];
  // In and out across the east edge every tick for half a minute.
  for (let i = 0; i < 6; i += 1) {
    h.advance(5_000);
    h.set([contact('A', 0, i % 2 ? 1.01 : 0.99)]);
    flips.push(...h.watcher.tick().map((e) => e.type));
  }
  assert.deepEqual(flips, ['enter'], 'one alert, not six');
  // It ends up outside; once the quiet time is over that is reported once.
  h.set([contact('A', 0, 1.2)]);
  h.advance(QUIET_AFTER_ALERT_MS);
  assert.deepEqual(
    h.watcher.tick().map((e) => e.type),
    ['leave'],
  );
  assert.deepEqual(h.watcher.tick(), []);
});

test('a contact that comes back to the side last reported is no news', () => {
  const h = harness([contact('A', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.set([contact('A', 0, 0)]);
  assert.equal(h.watcher.tick().length, 1);
  h.advance(5_000);
  h.set([contact('A', 3, 3)]);
  assert.deepEqual(h.watcher.tick(), [], 'quiet just after the entry');
  h.advance(5_000);
  h.set([contact('A', 0, 0)]);
  h.advance(QUIET_AFTER_ALERT_MS);
  assert.deepEqual(h.watcher.tick(), [], 'still inside, as last reported');
});

test('the quiet time is per contact: others still alert at once', () => {
  const h = harness([contact('A', 5, 5), contact('B', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.set([contact('A', 0, 0), contact('B', 5, 5)]);
  assert.equal(h.watcher.tick().length, 1);
  h.advance(5_000);
  h.set([contact('A', 0, 0), contact('B', 0, 0)]);
  assert.deepEqual(
    h.watcher.tick().map((e) => [e.type, e.contact.id]),
    [['enter', 'B']],
  );
});

test('a contact that drops out of its feed is forgotten, not reported as leaving', () => {
  const h = harness([contact('A', 0, 0)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.set([]);
  h.advance(30_000);
  assert.deepEqual(h.watcher.tick(), []);
  h.advance(60_000);
  assert.deepEqual(h.watcher.tick(), []);
  // Back after being forgotten: a fresh baseline, not an entry.
  h.set([contact('A', 0, 0)]);
  assert.deepEqual(h.watcher.tick(), []);
});

test('a contact that first appears inside (feed coverage grew) is not an entry', () => {
  const h = harness([contact('A', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.set([contact('A', 5, 5), contact('NEW', 0, 0)]);
  assert.deepEqual(h.watcher.tick(), []);
  // Once seen inside, leaving is a real crossing.
  h.set([contact('A', 5, 5), contact('NEW', 4, 4)]);
  assert.deepEqual(
    h.watcher.tick().map((e) => [e.type, e.contact.id]),
    [['leave', 'NEW']],
  );
});

test('a paused fence is silent and resumes with a fresh baseline', () => {
  const h = harness([contact('A', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.watcher.setPaused('z', true);
  h.set([contact('A', 0, 0)]);
  assert.deepEqual(h.watcher.tick(), []);
  h.watcher.setPaused('z', false);
  assert.deepEqual(h.watcher.tick(), [], 'already inside when resumed');
});

test('disarming stops alerts; renames show in later alerts', () => {
  const h = harness([contact('A', 5, 5)]);
  h.watcher.arm({ id: 'z', name: 'Harbor', geometry: SQUARE });
  h.watcher.rename('z', 'Port');
  h.set([contact('A', 0, 0)]);
  assert.equal(h.watcher.tick()[0].fenceName, 'Port');
  assert.equal(h.watcher.disarm('z'), true);
  h.set([contact('A', 5, 5)]);
  assert.deepEqual(h.watcher.tick(), []);
});

test('alert text names one contact, and counts several', () => {
  const t = (key, p) => key.replace(/\{(\w+)\}/g, (_, k) => p[k]);
  const enter = (id) => ({
    fenceId: 'z',
    fenceName: 'Harbor',
    type: 'enter',
    contact: contact(id, 0, 0),
  });
  assert.deepEqual(crossingMessages([enter('AAL12')], t), [
    'AAL12 entered Harbor',
  ]);
  assert.deepEqual(
    crossingMessages(
      [enter('A'), enter('B'), { ...enter('C'), type: 'leave' }],
      t,
    ),
    ['2 contacts entered Harbor', 'C left Harbor'],
  );
});

test('contacts are read from each moving layer and bad positions are skipped', () => {
  const layers = new Map([
    [
      'flights',
      {
        module: {
          getAllPositions: () => [
            { id: 'abc', label: 'AAL1', latitude: 1, longitude: 2 },
            { id: 'bad', latitude: 'x', longitude: 2 },
            { id: '4ca1fa', label: '@@@@@@@@', latitude: 3, longitude: 4 },
          ],
        },
      },
    ],
    [
      'ais-live-vessels',
      {
        module: {
          getAllPositions: () => {
            throw new Error('not ready');
          },
        },
      },
    ],
  ]);
  const contacts = readContacts({ layers });
  assert.deepEqual(
    contacts.map((c) => [c.key, c.label, c.kind]),
    [
      ['flights:abc', 'AAL1', 'aircraft'],
      ['flights:4ca1fa', '4ca1fa', 'aircraft'],
    ],
  );
});

test('the Draw action toggles watching and stops when its shape is removed', () => {
  let marks = [{ id: 'z', manual: true, name: 'Harbor' }];
  const toasts = [];
  const flights = { getAllPositions: () => [] };
  const fences = createGeofences({
    dataManager: { layers: new Map([['flights', { module: flights }]]) },
    notify: (m) => toasts.push(m),
  });
  fences.action.attach({ annotations: { list: () => marks } });
  try {
    const armed = fences.action.run({
      id: 'z',
      title: 'Harbor',
      geometry: SQUARE,
    });
    assert.match(armed, /Turn on Flights or Vessels/);
    assert.equal(fences.watcher.isArmed('z'), true);
    assert.match(
      fences.action.run({ id: 'z', title: 'Harbor', geometry: SQUARE }),
      /Stopped/,
    );
    assert.equal(fences.watcher.isArmed('z'), false);
    assert.match(fences.action.label('Harbor'), /Harbor/);
    assert.deepEqual(fences.action.shapes, ['area']);
  } finally {
    fences.destroy();
  }
  marks = [];
});
