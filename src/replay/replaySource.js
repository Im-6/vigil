import { createTrackRecorder } from './trackRecorder.js';

/**
 * A live source (flights, military aircraft or vessels; see
 * src/sources/live/contract.js) that also replays what it has seen.
 *
 * Every live snapshot passes through unchanged and is recorded on the way
 * (src/replay/trackRecorder.js). The source then declares a timeline over the
 * recorded stretch, so its layer follows the World Timeline
 * (src/time/snapshotTimeline.js): at the live edge it polls as before, and at
 * an earlier time it shows the recorded snapshot, each contact carrying its
 * fixes around the time so it moves smoothly as the timeline plays.
 *
 * Away from the live edge the layer stops polling, so nothing new is recorded
 * until the timeline is back at live.
 *
 * @param {object} source The live source to wrap.
 * @param {{kind?: 'aircraft'|'vessel',
 *   recorder?: ReturnType<typeof createTrackRecorder>,
 *   now?: () => number}} [options]
 */
export function withTrackReplay(
  source,
  { kind = 'aircraft', now = () => Date.now(), recorder } = {},
) {
  if (!source || typeof source.getSnapshot !== 'function')
    throw new TypeError('Track replay needs a live source with getSnapshot');
  recorder ??= createTrackRecorder({ kind, now });
  const { stepMs, spanMs } = recorder.settings;

  // The source's own methods (enrichment, identities) carry over as they are.
  const replayed = { ...source };
  replayed.trackReplay = recorder;
  replayed.timeline = Object.freeze({
    coverage: () => recorder.coverage(),
    stepMs,
    spanMs,
    subscribe: (listener) => recorder.subscribe(listener),
  });

  replayed.getSnapshot = async function getSnapshot(query = {}, options = {}) {
    const atMs = query?.atMs;
    if (atMs === undefined || atMs === null) {
      // At the live edge: the source's own snapshot, recorded as it passes.
      const snapshot = await source.getSnapshot(query, options);
      options?.signal?.throwIfAborted?.();
      try {
        recorder.record(snapshot);
      } catch (error) {
        // A recording that fails never costs the live layer its snapshot.
        console.error('Track replay could not record a snapshot', error);
      }
      return snapshot;
    }
    options?.signal?.throwIfAborted?.();
    const recorded = recorder.snapshotAt(atMs);
    const records = recorded?.records ?? [];
    const observedAtMs = recorded?.observedAtMs ?? null;
    const label = recorded?.source || source.label || '';
    return {
      records,
      retainIds: new Set(),
      complete: true,
      rejectedCount: 0,
      source: label,
      coverage: recorded?.coverage || 'recorded in this browser',
      observedAtMs,
      ageMs: observedAtMs === null ? null : Math.max(0, atMs - observedAtMs),
      stale: false,
      freshness: observedAtMs === null ? 'unknown' : 'current',
      atMs,
      // A vessel snapshot at a time reports the transport live (contract.js).
      ...(kind === 'vessel' && { transportStatus: 'live' }),
      replay: true,
    };
  };

  if (typeof source.getTrack === 'function') {
    replayed.getTrack = async function getTrack(reference, options = {}) {
      const atMs = options?.atMs;
      if (atMs === undefined || atMs === null)
        return source.getTrack(reference, options);
      options?.signal?.throwIfAborted?.();
      return { records: recorder.trackAt(reference, atMs), complete: false };
    };
  }
  return replayed;
}
