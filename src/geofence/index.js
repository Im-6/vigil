/**
 * VIGIL geofences (fork addition): the "Watch" button on a drawn area's row in
 * UTILITIES ▸ Draw, and the timer that checks armed areas.
 *
 * Wiring: src/standalone/tools.js passes `geofence.action` among the Draw row
 * actions; src/app/tools.js hands the annotation board to `attach()` once it
 * exists, so a removed shape stops its fence and a hidden one pauses it.
 */
import { t } from '../i18n/index.js';
import {
  TICK_MS,
  createGeofenceWatcher,
  crossingMessages,
  readContacts,
} from './watcher.js';

/**
 * @param {object} deps
 * @param {object} deps.dataManager The app's layer registry.
 * @param {(message: string) => void} deps.notify Shows an alert (the app toast).
 * @param {(fn: () => void) => void} [deps.defer] Registers teardown.
 */
export function createGeofences({ dataManager, notify, defer = () => {} }) {
  let annotations = null;
  let timer = null;

  const watcher = createGeofenceWatcher({
    contacts: () => readContacts(dataManager),
    onCrossings: (events) => {
      const messages = crossingMessages(events, t);
      for (const event of events)
        console.info(
          `[geofence] ${event.contact?.label} ${event.type === 'enter' ? 'entered' : 'left'} ${event.fenceName}`,
        );
      if (messages.length) notify(messages.join(' · '));
    },
  });

  /** Drops fences whose shape is gone; pauses hidden ones; follows renames. */
  function syncWithBoard() {
    if (!annotations?.list) return;
    const marks = new Map(
      annotations
        .list()
        .filter((m) => m?.manual)
        .map((m) => [m.id, m]),
    );
    for (const id of watcher.armedIds()) {
      const mark = marks.get(id);
      if (!mark) {
        watcher.disarm(id);
        continue;
      }
      watcher.setPaused(id, mark.hidden === true);
      if (mark.name) watcher.rename(id, mark.name);
    }
  }

  function tick() {
    syncWithBoard();
    watcher.tick();
    if (!watcher.armedIds().length) stop();
  }

  function start() {
    if (!timer) timer = setInterval(tick, TICK_MS);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }
  defer(stop);

  /** The Draw row action: press to watch an area, press again to stop. */
  const action = {
    id: 'geofence',
    icon: 'radar',
    shapes: ['area'],
    label: (name) => t('Watch {name} for entries and exits', { name }),
    run: ({ id, title, geometry }) => {
      if (watcher.isArmed(id)) {
        watcher.disarm(id);
        if (!watcher.armedIds().length) stop();
        return t('Stopped watching.');
      }
      const inside = watcher.arm({ id, name: title, geometry });
      if (inside === null) return '';
      start();
      if (!readContacts(dataManager).length)
        return t('Watching. Turn on Flights or Vessels to get alerts.');
      return t(
        'Watching: alerts when aircraft or vessels enter or leave. {count} inside now.',
        { count: inside },
      );
    },
  };

  /** Gives the watcher the annotation board (removal, hide, rename). */
  action.attach = ({ annotations: board } = {}) => {
    annotations = board ?? null;
  };

  return { action, watcher, destroy: stop };
}
