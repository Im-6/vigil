/**
 * Self-hosted fonts (fork addition). Each package ships its own .woff2 files,
 * which Vite copies into the build and serves from this app's own origin —
 * nothing is fetched from Google Fonts. @font-face rules only download a file
 * once the page uses that font, so unused choices cost nothing.
 * All fonts are under the SIL Open Font License.
 */

// Interface fonts.
import '@fontsource-variable/inter';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-sans/700.css';
import '@fontsource-variable/manrope';
import '@fontsource-variable/source-sans-3';
import '@fontsource-variable/space-grotesk';

// Data / HUD fonts.
import '@fontsource-variable/jetbrains-mono';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import '@fontsource-variable/fira-code';
import '@fontsource-variable/source-code-pro';
