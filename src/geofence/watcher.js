/**
 * VIGIL geofences (fork addition): alert when a tracked aircraft or vessel
 * enters or leaves a drawn area.
 *
 * A fence is a drawn area's GeoJSON geometry (annotations/drawMarks.js
 * `drawMarkGeometry`). Every tick the watcher reads current positions from
 * the moving layers (each layer module's `getAllPositions()`), tests them
 * against every armed fence with an even-odd point-in-ring test, and reports
 * crossings since the previous tick.
 *
 * Only an observed crossing alerts: a contact must be seen on one side and
 * then the other. Arming takes a baseline (what is already inside is not
 * news); a contact that first appears in its feed inside the area (a feed
 * refresh adding coverage) is not an entry; and one that drops out of its feed
 * is not taken to have left — it is forgotten quietly after `forgetAfterMs`.
 *
 * A contact that sits on a fence's edge (a ship at anchor, a holding pattern,
 * position jitter between feed updates) would otherwise alert at every flip.
 * After an alert, the same contact and fence stay quiet for `quietMs`; when
 * that ends, one alert reports where the contact is then, if it differs from
 * what was last reported. A genuine crossing is never lost, only held back
 * until the quiet time ends.
 */
import { pointInRing } from '../geoDistance.js';

/** Layers whose contacts move and can cross a fence. */
export const FENCE_LAYERS = Object.freeze([
  { layerId: 'flights', kind: 'aircraft' },
  { layerId: 'military', kind: 'aircraft' },
  { layerId: 'ais-live-vessels', kind: 'vessel' },
]);

export const TICK_MS = 5000;
const FORGET_AFTER_MS = 120_000;
export const QUIET_AFTER_ALERT_MS = 60_000;
const MAX_PER_LAYER = 20_000;

/** The polygons of a Polygon or MultiPolygon, as arrays of rings. */
function polygonsOf(geometry) {
  if (geometry?.type === 'Polygon') return [geometry.coordinates];
  if (geometry?.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

/** A fence's polygons and bounding box, or null when it has no area. */
export function compileFence(geometry) {
  const polygons = polygonsOf(geometry).filter(
    (rings) => Array.isArray(rings?.[0]) && rings[0].length >= 3,
  );
  if (!polygons.length) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [outer] of polygons)
    for (const [lon, lat] of outer) {
      west = Math.min(west, lon);
      east = Math.max(east, lon);
      south = Math.min(south, lat);
      north = Math.max(north, lat);
    }
  return { polygons, bbox: { west, south, east, north } };
}

/** Whether a point lies in a compiled fence (holes excluded). */
export function insideFence(fence, lat, lon) {
  if (!fence || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  const { west, south, east, north } = fence.bbox;
  if (lon < west || lon > east || lat < south || lat > north) return false;
  return fence.polygons.some(
    ([outer, ...holes]) =>
      pointInRing(outer, lat, lon) &&
      !holes.some((hole) => pointInRing(hole, lat, lon)),
  );
}

/** Current contacts from the moving layers: `{ key, id, label, kind, lat, lon }`. */
export function readContacts(dataManager, layers = FENCE_LAYERS) {
  const contacts = [];
  for (const { layerId, kind } of layers) {
    const module = dataManager?.layers?.get?.(layerId)?.module;
    let positions = [];
    try {
      positions = module?.getAllPositions?.(MAX_PER_LAYER) ?? [];
    } catch {
      continue; // A layer that is not ready contributes nothing this tick.
    }
    for (const p of positions) {
      const lat = Number(p?.latitude);
      const lon = Number(p?.longitude);
      if (p?.id == null || !Number.isFinite(lat) || !Number.isFinite(lon))
        continue;
      contacts.push({
        key: `${layerId}:${p.id}`,
        id: String(p.id),
        // ADS-B pads a blank callsign with '@'; fall back to the id.
        label:
          String(p.label ?? '')
            .replace(/@+/g, '')
            .trim() || String(p.id),
        kind,
        layerId,
        lat,
        lon,
      });
    }
  }
  return contacts;
}

/**
 * The watcher. `onCrossings(events)` receives, per tick, every crossing as
 * `{ fenceId, fenceName, type: 'enter'|'leave', contact }`.
 * @param {object} deps
 * @param {() => object[]} deps.contacts Current contacts (see readContacts).
 * @param {(events: object[]) => void} deps.onCrossings
 * @param {() => number} [deps.now]
 */
export function createGeofenceWatcher({
  contacts,
  onCrossings,
  now = () => Date.now(),
  forgetAfterMs = FORGET_AFTER_MS,
  quietMs = QUIET_AFTER_ALERT_MS,
}) {
  /**
   * id → { id, name, fence, paused, sides }, where `sides` maps every contact
   * key seen while the fence is armed to its last known side and the side
   * last reported for it: { inside, reported, quietUntil, at: lastSeenMs }.
   */
  const fences = new Map();

  /** A contact seen for the first time: its side is the baseline, not news. */
  function firstSight(fence, contact, at) {
    const inside = insideFence(fence, contact.lat, contact.lon);
    return { inside, reported: inside, quietUntil: 0, at };
  }

  /** Every current contact's side of a fence, as a fresh `sides` map. */
  function baseline(fence, list, at) {
    const sides = new Map();
    for (const c of list) sides.set(c.key, firstSight(fence, c, at));
    return sides;
  }
  const countInside = (sides) =>
    [...sides.values()].filter((side) => side.inside).length;

  /** Arms a fence; returns how many contacts are inside it now, or null. */
  function arm({ id, name, geometry }) {
    const fence = compileFence(geometry);
    if (!fence) return null;
    const sides = baseline(fence, contacts(), now());
    fences.set(id, { id, name, fence, paused: false, sides });
    return countInside(sides);
  }

  function disarm(id) {
    return fences.delete(id);
  }

  function isArmed(id) {
    return fences.has(id);
  }

  /** Pauses (hidden shape) or resumes a fence; resuming takes a new baseline. */
  function setPaused(id, paused) {
    const entry = fences.get(id);
    if (!entry || entry.paused === paused) return;
    entry.paused = paused;
    if (!paused) entry.sides = baseline(entry.fence, contacts(), now());
  }

  /** Renames a fence so alerts use the shape's current name. */
  function rename(id, name) {
    const entry = fences.get(id);
    if (entry) entry.name = name;
  }

  /**
   * One check. A crossing is only reported when a contact was last reported
   * on the other side: one first seen this tick (a feed adding coverage, a
   * new flight) only sets its baseline, wherever it is, and one that alerted
   * within `quietMs` waits until that time is up.
   */
  function tick() {
    if (!fences.size) return [];
    const list = contacts();
    const at = now();
    const events = [];
    for (const entry of fences.values()) {
      if (entry.paused) continue;
      for (const contact of list) {
        const side = entry.sides.get(contact.key);
        if (!side) {
          entry.sides.set(contact.key, firstSight(entry.fence, contact, at));
          continue;
        }
        side.inside = insideFence(entry.fence, contact.lat, contact.lon);
        side.at = at;
        if (side.inside === side.reported || at < side.quietUntil) continue;
        events.push({
          fenceId: entry.id,
          fenceName: entry.name,
          type: side.inside ? 'enter' : 'leave',
          contact,
        });
        side.reported = side.inside;
        side.quietUntil = at + quietMs;
      }
      // Contacts gone from their feed are forgotten quietly.
      for (const [key, side] of entry.sides)
        if (at - side.at > forgetAfterMs) entry.sides.delete(key);
    }
    if (events.length) onCrossings(events);
    return events;
  }

  return {
    arm,
    disarm,
    isArmed,
    setPaused,
    rename,
    tick,
    armedIds: () => [...fences.keys()],
  };
}

/**
 * One toast line per fence and direction: a single contact by name, several
 * by count.
 * @param {object[]} events
 * @param {(key: string, params: object) => string} t
 */
export function crossingMessages(events, t) {
  const groups = new Map();
  for (const e of events) {
    const key = `${e.fenceId}\u0000${e.type}`;
    if (!groups.has(key)) groups.set(key, { ...e, contacts: [] });
    groups.get(key).contacts.push(e.contact);
  }
  return [...groups.values()].map((g) => {
    const zone = g.fenceName;
    if (g.contacts.length === 1) {
      const label = g.contacts[0]?.label ?? '';
      return g.type === 'enter'
        ? t('{label} entered {zone}', { label, zone })
        : t('{label} left {zone}', { label, zone });
    }
    const count = g.contacts.length;
    return g.type === 'enter'
      ? t('{count} contacts entered {zone}', { count, zone })
      : t('{count} contacts left {zone}', { count, zone });
  });
}
