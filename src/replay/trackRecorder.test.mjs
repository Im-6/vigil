import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTrackRecorder,
  TRACK_REPLAY_KINDS,
  TRACK_REPLAY_MIN_SPAN_MS,
} from './trackRecorder.js';
import { readTimelineFixes } from '../time/timelineFixes.js';

const T = Date.UTC(2026, 11, 12, 12);

const aircraft = (id, atMs, fields = {}) => ({
  id,
  reference: id,
  latitude: 40,
  longitude: -74,
  callsign: `CALL${id}`,
  positionTimeMs: atMs,
  contactTimeMs: atMs,
  baroAltitudeM: 10_000,
  ellipsoidAltitudeM: 10_030,
  onGround: false,
  speedMps: 230,
  courseDeg: 90,
  ...fields,
});

/** A recorder with a wall clock the test moves. */
function recorderAt(options = {}) {
  const clock = { now: T };
  const recorder = createTrackRecorder({ now: () => clock.now, ...options });
  const poll = (records, atMs = clock.now) => {
    clock.now = atMs;
    return recorder.record({
      records,
      observedAtMs: atMs,
      source: 'Fixture feed',
      coverage: 'worldwide upstream snapshot',
    });
  };
  return { clock, recorder, poll };
}

test('nothing is offered for replay until a minute is recorded', () => {
  const { recorder, poll } = recorderAt();
  assert.equal(recorder.coverage(), null);
  poll([aircraft('a1', T)], T);
  assert.equal(recorder.coverage(), null, 'one snapshot is no stretch');
  poll([aircraft('a1', T + 30_000)], T + 30_000);
  assert.equal(recorder.coverage(), null);
  poll([aircraft('a1', T + TRACK_REPLAY_MIN_SPAN_MS)], T + TRACK_REPLAY_MIN_SPAN_MS);
  assert.deepEqual(recorder.coverage(), {
    start: T,
    end: T + TRACK_REPLAY_MIN_SPAN_MS,
  });
});

test('a snapshot at a time puts each contact at its fix then, with fixes around it', () => {
  const { recorder, poll } = recorderAt();
  for (let i = 0; i <= 10; i++) {
    const atMs = T + i * 30_000;
    poll([aircraft('a1', atMs, { longitude: -74 + i * 0.1, courseDeg: 90 + i })], atMs);
  }
  const at = T + 4 * 30_000 + 10_000;
  const snapshot = recorder.snapshotAt(at);
  assert.equal(snapshot.observedAtMs, T + 4 * 30_000, 'the newest snapshot by then');
  assert.equal(snapshot.source, 'Fixture feed');
  assert.equal(snapshot.records.length, 1);
  const [record] = snapshot.records;
  assert.equal(record.id, 'a1');
  assert.equal(record.callsign, 'CALL' + 'a1', 'identity from the template');
  assert.ok(Math.abs(record.longitude - (-74 + 0.4)) < 1e-4);
  assert.equal(record.positionTimeMs, T + 4 * 30_000);
  assert.equal(record.courseDeg, 94);
  assert.ok(record.positionTimeMs <= at, 'never observed after the time');
  // The fixes span the time either side, and the layer can read them.
  const fixes = readTimelineFixes(record.fixes);
  assert.ok(fixes, 'two fixes or more');
  assert.equal(fixes[0].atMs, T, 'from the first one within the span');
  assert.equal(fixes.at(-1).atMs, T + 10 * 30_000, 'to the last one within it');
  assert.equal(fixes[0].altitudeM, 10_000, 'barometric altitude, as fixes carry');
  assert.equal(fixes[0].onGround, false);
});

test('before the first recording there is nothing, and a contact long gone is not there', () => {
  const { recorder, poll } = recorderAt();
  poll([aircraft('a1', T), aircraft('a2', T)], T);
  poll([aircraft('a1', T + 60_000)], T + 60_000);
  for (let i = 2; i <= 6; i++)
    poll([aircraft('a1', T + i * 60_000)], T + i * 60_000);
  assert.equal(recorder.snapshotAt(T - 1), null);
  const early = recorder.snapshotAt(T + 30_000);
  assert.deepEqual(
    early.records.map((record) => record.id).sort(),
    ['a1', 'a2'],
  );
  const late = recorder.snapshotAt(T + 6 * 60_000);
  assert.deepEqual(
    late.records.map((record) => record.id),
    ['a1'],
    'a2 was last heard over three minutes before',
  );
});

test('fixes are kept spaced, with the newest position always kept', () => {
  const { recorder, poll } = recorderAt();
  const spacing = TRACK_REPLAY_KINDS.aircraft.spacingMs;
  // A poll every 5 s for a minute.
  for (let s = 0; s <= 60; s += 5)
    poll([aircraft('a1', T + s * 1000, { latitude: 40 + s / 100 })], T + s * 1000);
  const track = recorder.trackAt('a1', T + 60_000);
  for (let i = 2; i < track.length; i++)
    assert.ok(
      track[i].observedAtMs - track[i - 2].observedAtMs >= spacing,
      'no two steps closer than the spacing',
    );
  assert.equal(track.at(-1).observedAtMs, T + 60_000, 'the newest is kept');
  assert.ok(Math.abs(track.at(-1).latitude - 40.6) < 1e-4);
  assert.ok(track.length < 13, 'thinned');
});

test('a fix no newer than the last is ignored, and a record never outruns its snapshot', () => {
  const { recorder, poll } = recorderAt();
  poll([aircraft('a1', T)], T);
  poll([aircraft('a1', T)], T + 20_000);
  assert.equal(recorder.size().fixes, 1, 'the same report twice is one fix');
  // A record claiming a time after its snapshot is kept at the snapshot's.
  poll([aircraft('a1', T + 90_000)], T + 40_000);
  assert.equal(recorder.trackAt('a1', Infinity).at(-1).observedAtMs, T + 40_000);
});

test('the window lets go of old fixes and of contacts with none left', () => {
  const { recorder, poll } = recorderAt({ windowMs: 10 * 60_000 });
  poll([aircraft('old', T), aircraft('a1', T)], T);
  for (let i = 1; i <= 12; i++)
    poll([aircraft('a1', T + i * 60_000)], T + i * 60_000);
  assert.equal(recorder.size().contacts, 1, 'old is forgotten');
  assert.equal(recorder.trackAt('old', Infinity).length, 0);
  assert.equal(
    recorder.trackAt('a1', Infinity)[0].observedAtMs,
    T + 2 * 60_000,
    'only the last ten minutes stay',
  );
  assert.equal(recorder.coverage().start, T + 2 * 60_000);
});

test('over the fix budget, the contacts seen longest ago go first', () => {
  const { recorder, poll } = recorderAt({ maxFixes: 6 });
  poll([aircraft('a', T), aircraft('b', T)], T);
  poll([aircraft('a', T + 30_000), aircraft('b', T + 30_000)], T + 30_000);
  poll([aircraft('a', T + 60_000)], T + 60_000);
  poll([aircraft('a', T + 90_000), aircraft('c', T + 90_000)], T + 90_000);
  assert.equal(recorder.trackAt('b', Infinity).length, 0, 'b went first');
  assert.ok(recorder.trackAt('a', Infinity).length > 0);
  assert.ok(recorder.trackAt('c', Infinity).length > 0);
  assert.ok(recorder.size().fixes <= 6);
});

test('a full ring keeps the newest fixes in order', () => {
  // Three minutes at 20 s spacing: room for ten fixes.
  const { recorder, poll } = recorderAt({ windowMs: 3 * 60_000, maxFixes: 1e6 });
  for (let i = 0; i < 40; i++)
    poll([aircraft('a1', T + i * 20_000, { latitude: i })], T + i * 20_000);
  const track = recorder.trackAt('a1', Infinity);
  assert.ok(track.length <= 10);
  for (let i = 1; i < track.length; i++)
    assert.ok(track[i].observedAtMs > track[i - 1].observedAtMs);
  assert.equal(track.at(-1).latitude, 39);
});

test('records without a usable position or id are skipped', () => {
  const { recorder, poll } = recorderAt();
  const kept = poll([
    aircraft('', T),
    aircraft('a1', T, { latitude: null }),
    aircraft('a2', T, { latitude: 95 }),
    { id: 'a3', latitude: 40, longitude: -74 },
  ]);
  assert.equal(kept, 1, 'only a3, kept at the snapshot time');
  assert.equal(recorder.trackAt('a3', Infinity)[0].observedAtMs, T);
});

test('vessels are recorded by their observation time, on the sea surface', () => {
  const { recorder, poll } = recorderAt({ kind: 'vessel' });
  const vessel = (atMs, lat) => ({
    id: 'v1',
    reference: 'ref-v1',
    mmsi: '123456789',
    name: 'FIXTURE',
    latitude: lat,
    longitude: 4,
    observedAtMs: atMs,
    speedMps: 5,
    courseDeg: 180,
  });
  for (let i = 0; i <= 5; i++)
    poll([vessel(T + i * 120_000, 52 - i * 0.01)], T + i * 120_000);
  const snapshot = recorder.snapshotAt(T + 3 * 120_000 + 1);
  assert.equal(snapshot.records[0].observedAtMs, T + 3 * 120_000);
  assert.equal(snapshot.records[0].name, 'FIXTURE');
  assert.equal(
    'altitudeM' in snapshot.records[0],
    false,
    'a ship gains no altitude',
  );
  assert.ok(readTimelineFixes(snapshot.records[0].fixes));
  const track = recorder.trackAt('ref-v1', T + 2 * 120_000);
  assert.equal(track.length, 3, 'asked by its reference, up to the time');
  assert.equal(track[0].altitudeDatum, 'sea-surface');
});

test('listeners hear each recording and clearing', () => {
  const { recorder, poll } = recorderAt();
  let heard = 0;
  const stop = recorder.subscribe(() => heard++);
  poll([aircraft('a1', T)], T);
  recorder.clear();
  assert.equal(heard, 2);
  assert.equal(recorder.size().contacts, 0);
  stop();
  poll([aircraft('a1', T + 1)], T + 1);
  assert.equal(heard, 2);
});

test('an unknown kind is refused', () => {
  assert.throws(() => createTrackRecorder({ kind: 'trains' }), /Unknown/);
});
