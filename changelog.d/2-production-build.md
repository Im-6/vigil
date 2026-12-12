- Serve a production build. `npm run build` then `npm start` serves the
  optimised bundle with the same API providers, Host allowlist, CSP and rate
  limits as the dev server, and the Dockerfile builds and serves it by default.
  `docs/DEPLOY.md` says what to set on Render (Im-6, #2).
