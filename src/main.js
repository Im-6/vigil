import './tailwind.css';
// Fork addition: VIGIL themes (fonts, light/dark, accents, Themes page).
import './themes/index.js';
// Fork addition: VIGIL offline / air-gapped mode (enforced earlier by
// public/vigil-offline-boot.js; this adds the local icon font and badge).
import './offline/index.js';
import { createStandaloneApplication } from './standalone/application.js';
import { startPageLocale } from './i18n/page.js';
import { showStartupFailure } from './app/startupFailure.js';
import { PHOTON_SETTING as photonSetting } from './search/photonSetting.js';

// The page's language loads before any view renders: its catalog, then the
// application that renders in it.
const application = startPageLocale(document).then(() =>
  createStandaloneApplication({
    googleApiKey: import.meta.env.GOOGLE_MAPS_API_KEY,
    cesiumToken: import.meta.env.CESIUM_ION_TOKEN,
    geospatial:
      photonSetting === undefined
        ? {}
        : { endpoints: { photon: photonSetting } },
    allowQaRegistration: import.meta.env.DEV,
  }),
);

application
  .then((app) => app.start())
  .catch((error) => {
    console.error('VIGIL initialization failed:', error);
    // A plain explanation and what to try, instead of the raw error line
    // (src/app/startupFailure.js). The raw message stays under Technical
    // details.
    showStartupFailure(error);
  });
