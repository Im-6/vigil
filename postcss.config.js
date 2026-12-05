// Fork addition: Tailwind CSS v4 through PostCSS.
//
// PostCSS (rather than @tailwindcss/vite) keeps the Vite plugin list exactly
// as upstream has it: the security plugins' order is pinned by tests, and
// upstream merges never touch this file. Setup lives in src/tailwind.css.
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
