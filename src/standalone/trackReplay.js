import {
  createFlightSource,
  createMilitarySource,
  createVesselSource,
} from '../sources/live/standalone.js';
import { withTrackReplay } from '../replay/replaySource.js';

/**
 * Fork addition: VIGIL track replay. The flight, military and vessel sources
 * record what they see at the live edge and replay it on the World Timeline
 * (src/replay/). A source the host already chose for one of them is used as
 * it is, unrecorded.
 *
 * The vessel source is made as src/standalone/layerSources.js makes it.
 * @param {Record<string, object>} [sources] The host's own source choices.
 * @returns {Record<string, object>} Those choices, with the replaying sources
 *   for any of the three the host left to the defaults.
 */
export function withTrackReplaySources(sources = {}) {
  const replay = {
    flights: () => withTrackReplay(createFlightSource(), { kind: 'aircraft' }),
    military: () =>
      withTrackReplay(createMilitarySource(), { kind: 'aircraft' }),
    vessels: () =>
      withTrackReplay(
        createVesselSource({
          apiUrl: import.meta.env?.VITE_AIS_LIVE_API_URL || '/api/vessels',
          origin: () => globalThis.document?.baseURI ?? 'http://localhost',
        }),
        { kind: 'vessel' },
      ),
  };
  const chosen = { ...sources };
  for (const [name, create] of Object.entries(replay))
    if (!Object.hasOwn(chosen, name)) chosen[name] = create();
  return chosen;
}
