import test from 'node:test';
import assert from 'node:assert/strict';
import { withTrackReplaySources } from './trackReplay.js';
import { readSnapshotTimeline } from '../sources/live/contract.js';

test('flights, military and vessels follow the World Timeline by default', () => {
  const sources = withTrackReplaySources();
  for (const name of ['flights', 'military', 'vessels'])
    assert.ok(readSnapshotTimeline(sources[name]), `${name} declares a timeline`);
  assert.equal(typeof sources.vessels.getTrack, 'function');
});

test('a source the host chose is kept as it is', () => {
  const flights = { getSnapshot: async () => ({ records: [] }) };
  const other = { getSnapshot: async () => ({ records: [] }) };
  const sources = withTrackReplaySources({ flights, other });
  assert.equal(sources.flights, flights);
  assert.equal(sources.other, other);
  assert.ok(readSnapshotTimeline(sources.military));
});
