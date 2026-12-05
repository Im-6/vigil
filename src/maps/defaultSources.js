import { MAP_STACKS } from './catalog.js';
import { photorealUnavailableReason } from './availability.js';
import { keySetupRequirementEnvVars } from '../keySetupCore.mjs';
import { t } from '../i18n/index.js';
import { mapEngine } from './engine.js';
import { OFFLINE_MAP_STACK, isOffline } from '../offline/state.js';

/** Fork addition (VIGIL offline mode): the bundled Natural Earth imagery. */
export const OFFLINE_DESCRIPTOR = Object.freeze({
  id: OFFLINE_MAP_STACK,
  label: 'Natural Earth', // i18n-ignore: imagery dataset name
  shortLabel: 'NE',
  kind: 'natural-earth',
  requiresIon: false,
});

/**
 * Select sources and setup guidance without putting provider branches in the
 * controller. Each source builds its imagery and terrain through the
 * `engine` given (the scene's map engine, `engine.js`), else the one the
 * adapter provided for viewers with no renderer, when it is first shown.
 */
export function createDefaultMapSources({
  googleTileset = null,
  cesiumToken = '',
  googleApiKey = '',
  engine = null,
  offline = isOffline(),
} = {}) {
  const engineOf = () => engine ?? mapEngine();
  const ionToken = String(cesiumToken || '').trim();
  const hasIon = Boolean(ionToken);
  const hasGoogle = Boolean(String(googleApiKey || '').trim());
  const terrain = {
    id: hasIon ? 'world' : 'keyless',
    create: hasIon
      ? (request) => engineOf().terrain.world(ionToken, request)
      : (request) => engineOf().terrain.keyless(request),
  };
  // Fork addition (VIGIL offline mode): only the bundled imagery works, on
  // the bare ellipsoid; every networked stack is unavailable and says why.
  const offlineTerrain = {
    id: 'ellipsoid',
    create: (request) => engineOf().terrain.ellipsoid(request),
  };
  // Registered beyond MAP_STACKS (as the registry allows), so the voice tool's
  // basemap list, the map tray and the share format stay as upstream ships them.
  const offlineSource = {
    descriptor: OFFLINE_DESCRIPTOR,
    available: true,
    unavailableReason: null,
    imagery: () => engineOf().imagery.naturalEarth(),
    terrain: offlineTerrain,
  };
  const offlineReason = () =>
    t('Unavailable in offline mode — it needs the internet');
  return {
    defaultId: offline
      ? OFFLINE_MAP_STACK
      : googleTileset
        ? 'photoreal'
        : 'esri-imagery',
    unknownId: offline ? OFFLINE_MAP_STACK : 'photoreal',
    recoveryId: offline ? null : googleTileset ? 'photoreal' : null,
    state: { hasCesiumIonToken: hasIon },
    sources: [
      ...MAP_STACKS.map((descriptor) => {
        const common = {
          descriptor,
          available: !descriptor.requiresIon || hasIon,
          // Read when shown, so it follows the locale.
          unavailableReason: descriptor.requiresIon
            ? () =>
                t('Needs {envVars} — add it in Provider Settings', {
                  envVars: keySetupRequirementEnvVars('cesium-ion'),
                })
            : null,
        };
        if (offline)
          return {
            ...common,
            available: false,
            unavailableReason: offlineReason,
            ...(descriptor.kind === 'photoreal' ? { tileset: null } : {}),
            imagery: () => engineOf().imagery.naturalEarth(),
            terrain: offlineTerrain,
          };
        if (descriptor.kind === 'photoreal')
          return {
            ...common,
            available: Boolean(googleTileset),
            unavailableReason: () =>
              photorealUnavailableReason(hasIon || hasGoogle),
            tileset: googleTileset,
          };
        const imagery =
          descriptor.kind === 'ion'
            ? () => engineOf().imagery.ion(descriptor.style, ionToken)
            : descriptor.id === 'osm'
              ? () => engineOf().imagery.osm()
              : () => engineOf().imagery.esri();
        return {
          ...common,
          imagery,
          terrain,
          ...(descriptor.id === 'esri-imagery'
            ? {
                // Esri is credited by its imagery layer, "Powered by Esri —
                // Source: …", in Data attribution while it is shown.
                constructionFallback: {
                  id: 'osm',
                  message: 'Esri Satellite is unavailable; using OSM',
                },
                tileFailureFallback: {
                  id: 'osm',
                  threshold: 2,
                  message: 'Esri Satellite tile requests failed; using OSM',
                },
              }
            : {}),
        };
      }),
      offlineSource,
    ],
  };
}
