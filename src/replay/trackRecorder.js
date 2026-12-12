/**
 * VIGIL track replay: a recording of where each live contact (aircraft,
 * military aircraft, vessels) was, kept in the browser while its layer is on
 * at the live edge, so the World Timeline can play it back.
 *
 * Each contact keeps a ring buffer of compact fixes (time, position, altitude,
 * course, speed, ground state), at least `spacingMs` apart, for the last
 * `windowMs`. Its newest record is kept once, as the template its replayed
 * records are made from: a replayed contact has the identity it was last seen
 * with, at the position and time of its fix. The recorder holds at most
 * `maxFixes` fixes in all; past that it lets go of the contacts seen longest
 * ago, so a busy worldwide feed cannot grow without bound.
 *
 * Nothing here is sent anywhere or stored on disk: a reload starts empty.
 */

/** How each kind of contact is recorded and played back. */
export const TRACK_REPLAY_KINDS = Object.freeze({
  aircraft: Object.freeze({
    // A fix every 20 s at most, for an hour.
    spacingMs: 20_000,
    windowMs: 60 * 60_000,
    // A contact not heard for this long before a time was not there then.
    presenceMs: 3 * 60_000,
    // Snapshots are answered locally, so the step only paces prefetching.
    stepMs: 60_000,
    // Each replayed record carries its fixes this far either side of the time.
    spanMs: 10 * 60_000,
    maxFixes: 600_000,
  }),
  vessel: Object.freeze({
    // Ships move slowly and report less often: a fix a minute, for two hours.
    spacingMs: 60_000,
    windowMs: 2 * 60 * 60_000,
    presenceMs: 20 * 60_000,
    stepMs: 2 * 60_000,
    spanMs: 15 * 60_000,
    maxFixes: 600_000,
  }),
});

/** The least recorded time before the timeline offers to replay it. */
export const TRACK_REPLAY_MIN_SPAN_MS = 60_000;

const FIRST_CAPACITY = 8;
// Values kept per fix: latitude, longitude, barometric or sea altitude,
// ellipsoid altitude, course, speed.
const LAT = 0;
const LON = 1;
const ALT = 2;
const ELLIPSOID = 3;
const COURSE = 4;
const SPEED = 5;
const VALUES = 6;
// Ground state: unknown, airborne, on the ground.
const GROUND_UNKNOWN = 0;
const AIRBORNE = 1;
const ON_GROUND = 2;

const finiteOr = (value, fallback = NaN) =>
  value != null && Number.isFinite(Number(value)) ? Number(value) : fallback;
const known = (value) => !Number.isNaN(value);
const orNull = (value) => (known(value) ? value : null);

/** The fields of a record that say where and when, per kind. */
const FIELDS = Object.freeze({
  aircraft: Object.freeze({
    timeOf: (record) =>
      finiteOr(record.positionTimeMs, finiteOr(record.contactTimeMs)),
    altitudeOf: (record) => finiteOr(record.baroAltitudeM),
    ellipsoidOf: (record) => finiteOr(record.ellipsoidAltitudeM),
    write(record, fix) {
      record.positionTimeMs = fix.atMs;
      record.contactTimeMs = fix.atMs;
      record.baroAltitudeM = fix.altitudeM;
      record.ellipsoidAltitudeM = fix.ellipsoidM;
    },
  }),
  vessel: Object.freeze({
    timeOf: (record) => finiteOr(record.observedAtMs),
    altitudeOf: (record) => finiteOr(record.altitudeM),
    ellipsoidOf: () => NaN,
    write(record, fix) {
      record.observedAtMs = fix.atMs;
      if ('altitudeM' in record) record.altitudeM = fix.altitudeM;
    },
  }),
});

/** One contact's fixes, oldest first, in a ring that grows to `capacity`. */
class FixRing {
  constructor(capacity) {
    this.capacity = capacity;
    this.size = Math.min(FIRST_CAPACITY, capacity);
    this.times = new Float64Array(this.size);
    this.values = new Float32Array(this.size * VALUES);
    this.ground = new Uint8Array(this.size);
    this.start = 0;
    this.count = 0;
  }

  slot(index) {
    return (this.start + index) % this.size;
  }

  timeAt(index) {
    return this.times[this.slot(index)];
  }

  grow() {
    const size = Math.min(this.capacity, this.size * 2);
    const times = new Float64Array(size);
    const values = new Float32Array(size * VALUES);
    const ground = new Uint8Array(size);
    for (let i = 0; i < this.count; i++) {
      const from = this.slot(i);
      times[i] = this.times[from];
      ground[i] = this.ground[from];
      values.set(
        this.values.subarray(from * VALUES, from * VALUES + VALUES),
        i * VALUES,
      );
    }
    this.times = times;
    this.values = values;
    this.ground = ground;
    this.size = size;
    this.start = 0;
  }

  write(slot, atMs, fix) {
    this.times[slot] = atMs;
    const base = slot * VALUES;
    this.values[base + LAT] = fix.lat;
    this.values[base + LON] = fix.lon;
    this.values[base + ALT] = fix.altitudeM;
    this.values[base + ELLIPSOID] = fix.ellipsoidM;
    this.values[base + COURSE] = fix.courseDeg;
    this.values[base + SPEED] = fix.speedMps;
    this.ground[slot] = fix.ground;
  }

  /**
   * Add a fix newer than the newest. Within `spacingMs` of the fix before
   * the newest, it takes the newest's place, so fixes stay spaced and the
   * newest position is always kept. Returns how many fixes were added (0 or
   * 1; a full ring drops its oldest to make room and still counts as 0).
   */
  push(atMs, fix, spacingMs) {
    if (this.count && atMs <= this.timeAt(this.count - 1)) return 0;
    if (this.count >= 2 && atMs - this.timeAt(this.count - 2) < spacingMs) {
      this.write(this.slot(this.count - 1), atMs, fix);
      return 0;
    }
    if (this.count === this.size && this.size < this.capacity) this.grow();
    if (this.count === this.size) {
      // Full: the oldest makes room.
      this.write(this.start, atMs, fix);
      this.start = (this.start + 1) % this.size;
      return 0;
    }
    this.write(this.slot(this.count), atMs, fix);
    this.count += 1;
    return 1;
  }

  /** Drop the fixes older than `cutoffMs`; returns how many went. */
  dropBefore(cutoffMs) {
    let dropped = 0;
    while (this.count && this.timeAt(0) < cutoffMs) {
      this.start = (this.start + 1) % this.size;
      this.count -= 1;
      dropped += 1;
    }
    return dropped;
  }

  /** The index of the newest fix at or before `atMs`, or -1. */
  atOrBefore(atMs) {
    let low = 0;
    let high = this.count - 1;
    let found = -1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (this.timeAt(mid) <= atMs) {
        found = mid;
        low = mid + 1;
      } else high = mid - 1;
    }
    return found;
  }

  fix(index) {
    const slot = this.slot(index);
    const base = slot * VALUES;
    const ground = this.ground[slot];
    return {
      atMs: this.times[slot],
      lat: this.values[base + LAT],
      lon: this.values[base + LON],
      altitudeM: orNull(this.values[base + ALT]),
      ellipsoidM: orNull(this.values[base + ELLIPSOID]),
      courseDeg: orNull(this.values[base + COURSE]),
      speedMps: orNull(this.values[base + SPEED]),
      onGround: ground === GROUND_UNKNOWN ? undefined : ground === ON_GROUND,
    };
  }
}

/** A replayed record's `fixes` entry, with only the fields the fix knows. */
function timelineFix(fix) {
  const out = {
    atMs: fix.atMs,
    lat: fix.lat,
    lon: fix.lon,
    altitudeM: fix.altitudeM,
  };
  if (fix.onGround !== undefined) out.onGround = fix.onGround;
  if (fix.courseDeg !== null) out.courseDeg = fix.courseDeg;
  if (fix.speedMps !== null) out.speedMps = fix.speedMps;
  return out;
}

/** A record as kept for a template: everything but its own fixes. */
function templateOf(record) {
  const { fixes: _fixes, ...rest } = record;
  return rest;
}

/**
 * Record a layer's live snapshots and answer what it looked like at a time.
 * @param {{kind?: 'aircraft'|'vessel', now?: () => number}
 *   & Partial<typeof TRACK_REPLAY_KINDS.aircraft>} [options]
 */
export function createTrackRecorder({
  kind = 'aircraft',
  now = () => Date.now(),
  ...overrides
} = {}) {
  if (!Object.hasOwn(TRACK_REPLAY_KINDS, kind))
    throw new TypeError(`Unknown track replay kind: ${kind}`);
  const settings = { ...TRACK_REPLAY_KINDS[kind], ...overrides };
  const fields = FIELDS[kind];
  const capacity = Math.max(
    2,
    Math.ceil(settings.windowMs / settings.spacingMs) + 1,
  );
  /** @type {Map<string, {ring: FixRing, template: object, lastSeenMs: number}>} */
  const contacts = new Map();
  // A contact's track is asked for by its reference, which may not be its id.
  const references = new Map();
  // The times of the snapshots recorded, oldest first, and their labels.
  const snapshots = [];
  let fixCount = 0;
  const listeners = new Set();

  const tell = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.error('Track replay listener failed', error);
      }
    }
  };

  const forget = (id) => {
    const contact = contacts.get(id);
    if (!contact) return;
    fixCount -= contact.ring.count;
    contacts.delete(id);
    const reference = contact.template.reference;
    if (reference != null && references.get(String(reference)) === id)
      references.delete(String(reference));
  };

  function prune(newestMs) {
    const cutoff = newestMs - settings.windowMs;
    while (snapshots.length && snapshots[0].atMs < cutoff) snapshots.shift();
    for (const [id, contact] of contacts) {
      fixCount -= contact.ring.dropBefore(cutoff);
      if (!contact.ring.count) forget(id);
    }
    if (fixCount <= settings.maxFixes) return;
    // Over budget: let go of the contacts seen longest ago first.
    const bySeen = [...contacts].sort(
      (a, b) => a[1].lastSeenMs - b[1].lastSeenMs,
    );
    for (const [id] of bySeen) {
      if (fixCount <= settings.maxFixes) break;
      forget(id);
    }
  }

  return {
    kind,
    settings: Object.freeze({ ...settings }),

    /**
     * Keep a live snapshot's contacts. A snapshot with no time of its own is
     * kept at `now()`; a record with no time of its own, at the snapshot's.
     * @param {{records?: object[], observedAtMs?: number|null,
     *   source?: string, coverage?: string}} snapshot
     * @returns {number} How many contacts it kept a fix for.
     */
    record(snapshot) {
      const records = Array.isArray(snapshot?.records) ? snapshot.records : [];
      const wallMs = now();
      const snapshotMs = Math.min(
        wallMs,
        finiteOr(snapshot?.observedAtMs, wallMs),
      );
      let kept = 0;
      for (const record of records) {
        const id = typeof record?.id === 'string' ? record.id : '';
        const lat = finiteOr(record?.latitude);
        const lon = finiteOr(record?.longitude);
        if (!id || !known(lat) || !known(lon) || Math.abs(lat) > 90) continue;
        // A fix is never later than the snapshot that brought it.
        const atMs = Math.min(
          snapshotMs,
          finiteOr(fields.timeOf(record), snapshotMs),
        );
        let contact = contacts.get(id);
        if (!contact) {
          contact = {
            ring: new FixRing(capacity),
            template: null,
            lastSeenMs: atMs,
          };
          contacts.set(id, contact);
        }
        const ground =
          record.onGround === true
            ? ON_GROUND
            : record.onGround === false
              ? AIRBORNE
              : GROUND_UNKNOWN;
        const added = contact.ring.push(
          atMs,
          {
            lat,
            lon,
            altitudeM: fields.altitudeOf(record),
            ellipsoidM: fields.ellipsoidOf(record),
            courseDeg: finiteOr(record.courseDeg),
            speedMps: finiteOr(record.speedMps),
            ground,
          },
          settings.spacingMs,
        );
        fixCount += added;
        if (atMs >= contact.lastSeenMs || !contact.template) {
          contact.template = templateOf(record);
          contact.lastSeenMs = atMs;
          if (record.reference != null)
            references.set(String(record.reference), id);
        }
        kept += 1;
      }
      const newest = snapshots.at(-1);
      if (!newest || snapshotMs > newest.atMs)
        snapshots.push({
          atMs: snapshotMs,
          source: typeof snapshot?.source === 'string' ? snapshot.source : '',
          coverage:
            typeof snapshot?.coverage === 'string' ? snapshot.coverage : '',
        });
      prune(snapshotMs);
      tell();
      return kept;
    },

    /**
     * The stretch of time recorded, `{start, end}`, or null with less than
     * TRACK_REPLAY_MIN_SPAN_MS of it.
     */
    coverage() {
      const cutoff = now() - settings.windowMs;
      const first = snapshots.find((snapshot) => snapshot.atMs >= cutoff);
      const last = snapshots.at(-1);
      if (!first || !last || last.atMs - first.atMs < TRACK_REPLAY_MIN_SPAN_MS)
        return null;
      return { start: first.atMs, end: last.atMs };
    },

    /**
     * The world as recorded at `atMs`: each contact heard within
     * `presenceMs` before it, at its newest fix by then, with its fixes from
     * `spanMs` before the time to `spanMs` after it. Null before anything
     * was recorded at or before `atMs`.
     * @param {number} atMs
     */
    snapshotAt(atMs) {
      let shown = null;
      for (const snapshot of snapshots) {
        if (snapshot.atMs > atMs) break;
        shown = snapshot;
      }
      if (!shown) return null;
      const records = [];
      for (const [id, contact] of contacts) {
        const { ring } = contact;
        const index = ring.atOrBefore(atMs);
        if (index < 0) continue;
        const fix = ring.fix(index);
        if (atMs - fix.atMs > settings.presenceMs) continue;
        const record = { ...contact.template, id };
        record.latitude = fix.lat;
        record.longitude = fix.lon;
        if (fix.courseDeg !== null) record.courseDeg = fix.courseDeg;
        if (fix.speedMps !== null) record.speedMps = fix.speedMps;
        if (fix.onGround !== undefined) record.onGround = fix.onGround;
        fields.write(record, fix);
        const fixes = [];
        for (let i = 0; i < ring.count; i++) {
          const t = ring.timeAt(i);
          if (t < atMs - settings.spanMs) continue;
          if (t > atMs + settings.spanMs) break;
          fixes.push(timelineFix(ring.fix(i)));
        }
        if (fixes.length >= 2) record.fixes = fixes;
        else delete record.fixes;
        records.push(record);
      }
      return {
        records,
        observedAtMs: shown.atMs,
        source: shown.source,
        coverage: shown.coverage,
      };
    },

    /**
     * A contact's recorded track up to `atMs`, oldest first, as track points
     * (`{latitude, longitude, observedAtMs, ...}`); empty when unknown.
     * @param {string} reference Its reference, or its id.
     * @param {number} atMs
     */
    trackAt(reference, atMs) {
      const key = String(reference);
      const contact = contacts.get(references.get(key) ?? key);
      if (!contact) return [];
      const points = [];
      for (let i = 0; i < contact.ring.count; i++) {
        const fix = contact.ring.fix(i);
        if (fix.atMs > atMs) break;
        const point = {
          latitude: fix.lat,
          longitude: fix.lon,
          observedAtMs: fix.atMs,
        };
        if (kind === 'aircraft') {
          point.baroAltitudeM = fix.altitudeM;
          point.ellipsoidAltitudeM = fix.ellipsoidM;
          point.onGround = fix.onGround === true;
          if (fix.courseDeg !== null) point.courseDeg = fix.courseDeg;
        } else {
          point.altitudeDatum = 'sea-surface';
        }
        points.push(point);
      }
      return points;
    },

    /** Contacts and fixes held, for tests and the memory budget. */
    size: () => ({ contacts: contacts.size, fixes: fixCount }),

    /** Forget everything recorded. */
    clear() {
      contacts.clear();
      references.clear();
      snapshots.length = 0;
      fixCount = 0;
      tell();
    },

    /** Hear of each recording; returns the unsubscribe. */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
