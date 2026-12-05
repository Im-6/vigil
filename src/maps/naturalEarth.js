/**
 * Fork addition (VIGIL offline mode): Natural Earth II, the low-resolution
 * world imagery Cesium ships with its assets (levels 0–2, geodetic TMS), so a
 * globe draws with no network at all.
 */

/** The bundled tiles as a URL template (TMS rows counted from the bottom). */
export function naturalEarthTiles() {
  const base =
    typeof globalThis.CESIUM_BASE_URL === 'string' && globalThis.CESIUM_BASE_URL
      ? globalThis.CESIUM_BASE_URL.replace(/\/?$/, '/')
      : '/cesium/';
  return `${base}Assets/Textures/NaturalEarthII/{z}/{x}/{reverseY}.jpg`;
}

export const NATURAL_EARTH_MAX_LEVEL = 2;
export const NATURAL_EARTH_CREDIT = 'Natural Earth II'; // i18n-ignore: dataset name
