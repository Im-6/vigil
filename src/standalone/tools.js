import { createAssetDirectorySource } from '../director/packs/source.js';
import { createApplicationTools } from '../app/tools.js';
import { createGeofences } from '../geofence/index.js';
import { installOfflineLayerGuard } from '../offline/layerGuard.js';
import { startStandaloneChrome } from './startupChrome.js';
import { loadToolCatalog, loadWorkflowCatalog } from './toolCatalog.js';
export function createStandaloneTools(options) {
  // Fork addition: offline mode refuses layers that need the internet.
  const removeOfflineGuard = installOfflineLayerGuard(
    options?.data?.dataManager,
  );
  options?.defer?.(removeOfflineGuard);
  // Fork addition: VIGIL geofences — a "Watch" button on drawn areas.
  const geofences = createGeofences({
    dataManager: options?.data?.dataManager,
    notify: (message) => options?.controls?.styleManager?._showToast?.(message),
    defer: options?.defer,
  });
  return createApplicationTools({
    startChrome: startStandaloneChrome,
    sceneDataPacks: {
      sources: {
        assets: createAssetDirectorySource({
          // A panel names the app's address; see src/tools/globePanel.js.
          baseUrl: new URL(
            '/scene-assets/',
            globalThis.GEV_APP_BASE_URL ?? document.baseURI,
          ).href,
        }),
      },
    },
    workflowCatalog: loadWorkflowCatalog,
    ...options,
    drawMarkActions: [geofences.action, ...(options?.drawMarkActions ?? [])],
    voice: {
      supportedProviders: ['openai', 'gemini'],
      panel: true,
      toolCatalog: loadToolCatalog,
      ...options?.voice,
    },
  });
}
