import test from 'node:test';
import assert from 'node:assert/strict';
import { withTrackReplay } from './replaySource.js';
import { createTrackRecorder } from './trackRecorder.js';
import { readSnapshotTimeline } from '../sources/live/contract.js';
import { createWorldClock } from '../time/worldClock.js';
import { createSnapshotTimeline } from '../time/snapshotTimeline.js';

const T = Date.UTC(2026, 11, 12, 12);

const aircraft = (id, atMs, longitude) => ({
  id,
  reference: id,
  latitude: 40,
  longitude,
  callsign: 'TEST1',
  positionTimeMs: atMs,
  contactTimeMs: atMs,
  baroAltitudeM: 9_000,
  ellipsoidAltitudeM: 9_030,
  onGround: false,
  speedMps: 220,
  courseDeg: 90,
});

/** A live flight source whose snapshots the test sets, as /api/flights would. */
function liveSource(clock) {
  const asked = [];
  let next = [];
  const source = {
    label: 'Flights',
    async getSnapshot(query = {}) {
      asked.push(query);
      return {
        records: next,
        observedAtMs: clock.now,
        source: 'adsb.lol',
        coverage: 'worldwide upstream snapshot',
        freshness: 'current',
        stale: false,
      };
    },
    async getTrack(reference) {
      return { records: [{ reference, live: true }], complete: false };
    },
    async getEnrichment(query) {
      return { kind: query.kind };
    },
  };
  return { source, asked, set: (records) => (next = records) };
}

function replaying() {
  const clock = { now: T };
  const live = liveSource(clock);
  const recorder = createTrackRecorder({ now: () => clock.now });
  const source = withTrackReplay(live.source, { recorder });
  const poll = async (records, atMs) => {
    clock.now = atMs;
    live.set(records);
    return source.getSnapshot({ latitude: 40 });
  };
  return { clock, live, recorder, source, poll };
}

test('live snapshots pass through unchanged and are recorded', async () => {
  const r = replaying();
  const snapshot = await r.poll([aircraft('a1', T, -74)], T);
  assert.equal(snapshot.source, 'adsb.lol');
  assert.deepEqual(r.live.asked[0], { latitude: 40 }, 'the query is untouched');
  assert.equal(r.recorder.size().contacts, 1);
  assert.equal(r.source.label, 'Flights');
  assert.deepEqual(await r.source.getEnrichment({ kind: 'photo' }), {
    kind: 'photo',
  });
});

test('the source declares a timeline the layers accept', async () => {
  const r = replaying();
  const timeline = readSnapshotTimeline(r.source);
  assert.ok(timeline, 'a well-formed timeline');
  assert.ok(timeline.stepMs > 0);
  assert.ok(timeline.spanMs > 0, 'records carry their fixes');
  assert.equal(timeline.coverage(), null, 'nothing recorded yet');
  for (let i = 0; i <= 4; i++)
    await r.poll([aircraft('a1', T + i * 30_000, -74 + i / 10)], T + i * 30_000);
  assert.deepEqual(timeline.coverage(), { start: T, end: T + 120_000 });
  let heard = 0;
  const stop = timeline.subscribe(() => heard++);
  await r.poll([aircraft('a1', T + 150_000, -73.5)], T + 150_000);
  stop();
  assert.equal(heard, 1, 'each recording tells of new coverage');
});

test('a snapshot at a time comes from the recording, never the network', async () => {
  const r = replaying();
  for (let i = 0; i <= 4; i++)
    await r.poll([aircraft('a1', T + i * 30_000, -74 + i / 10)], T + i * 30_000);
  const polls = r.live.asked.length;
  const at = T + 65_000;
  const snapshot = await r.source.getSnapshot({ latitude: 40, atMs: at });
  assert.equal(r.live.asked.length, polls, 'no request went out');
  assert.equal(snapshot.atMs, at, 'the time is echoed');
  assert.equal(snapshot.observedAtMs, T + 60_000);
  assert.ok(snapshot.observedAtMs <= at);
  assert.equal(snapshot.freshness, 'current');
  assert.equal(snapshot.stale, false);
  assert.equal(snapshot.replay, true);
  assert.ok(snapshot.retainIds instanceof Set);
  assert.equal(snapshot.records.length, 1);
  assert.ok(Math.abs(snapshot.records[0].longitude - -73.8) < 1e-4);
  assert.ok(snapshot.records[0].fixes.length >= 2);
  // A time before anything was recorded has nobody in it.
  const before = await r.source.getSnapshot({ atMs: T - 60_000 });
  assert.deepEqual(before.records, []);
  assert.equal(before.freshness, 'unknown');
});

test('tracks at a time come from the recording; live tracks from the source', async () => {
  const r = replaying();
  for (let i = 0; i <= 3; i++)
    await r.poll([aircraft('a1', T + i * 30_000, -74 + i / 10)], T + i * 30_000);
  const replayed = await r.source.getTrack('a1', { atMs: T + 30_000 });
  assert.equal(replayed.records.length, 2, 'only points by then');
  assert.equal(replayed.complete, false);
  const live = await r.source.getTrack('a1', {});
  assert.deepEqual(live.records, [{ reference: 'a1', live: true }]);
});

test('a source without tracks gains none', () => {
  const source = withTrackReplay({ async getSnapshot() {} });
  assert.equal('getTrack' in source, false);
});

test('a recording that fails still returns the live snapshot', async () => {
  const recorder = {
    settings: { stepMs: 60_000, spanMs: 600_000 },
    record() {
      throw new Error('boom');
    },
    coverage: () => null,
    subscribe: () => () => {},
  };
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args);
  try {
    const source = withTrackReplay(
      { getSnapshot: async () => ({ records: [], source: 'x' }) },
      { recorder },
    );
    assert.equal((await source.getSnapshot()).source, 'x');
  } finally {
    console.error = original;
  }
  assert.equal(errors.length, 1);
});

test('vessels replayed at a time report the transport live', async () => {
  const source = withTrackReplay(
    { getSnapshot: async () => ({ records: [] }) },
    { kind: 'vessel' },
  );
  const snapshot = await source.getSnapshot({ atMs: T });
  assert.equal(snapshot.transportStatus, 'live');
});

test('a layer scrubbed back on the World Timeline shows the recording', async () => {
  // The page's clock, the flights layer's clock follower and the replaying
  // source, as src/layers/flights/index.js puts them together.
  const t = { wall: T, mono: 1_000 };
  const clock = createWorldClock({
    now: () => t.wall,
    monotonicNow: () => t.mono,
    setInterval: () => 0,
    clearInterval: () => {},
    requestFrame: null,
    cancelFrame: null,
  });
  const r = replaying();
  const shown = [];
  const follower = createSnapshotTimeline({
    id: 'flights',
    clock,
    source: () => r.source,
    load: async (atMs, { replace }) => {
      const snapshot = await r.source.getSnapshot({ latitude: 40, atMs });
      shown.push({ atMs, replace, snapshot });
      return true;
    },
    clear: () => shown.push({ cleared: true }),
    resumeLive: () => true,
    now: () => t.mono,
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  follower.start();
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  // Ten minutes of live polls, the layer on.
  for (let i = 0; i <= 20; i++) {
    t.wall = T + i * 30_000;
    await r.poll([aircraft('a1', t.wall, -74 + i / 20)], t.wall);
  }
  assert.equal(clock.isSupported(), true, 'the timeline now has time to show');
  assert.deepEqual(clock.coverage().start, T);
  assert.equal(follower.active(), false, 'at live the layer polls');
  // Scrub back five minutes.
  const polls = r.live.asked.length;
  clock.seek(T + 5 * 60_000);
  await flush();
  await flush();
  assert.equal(follower.active(), true);
  const loaded = shown.find((entry) => entry.snapshot);
  assert.ok(loaded, 'the follower asked for the recorded time');
  assert.equal(loaded.replace, true, 'a jump replaces every contact');
  const [record] = loaded.snapshot.records;
  assert.equal(record.id, 'a1');
  assert.ok(record.positionTimeMs <= T + 5 * 60_000);
  assert.ok(Math.abs(record.longitude - (-74 + 10 / 20)) < 1e-4);
  assert.equal(r.live.asked.length, polls, 'replay sent no request');
  follower.stop();
});
