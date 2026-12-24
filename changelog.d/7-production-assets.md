- Make `npm start` lighter on small hosts. The build writes Brotli and gzip
  copies of scripts, styles and data, which the server sends instead of
  compressing each file per visit, and content-hashed assets are cached for a
  year. Pages carry HSTS and an explicit referrer policy, `GET /api/health`
  answers uptime monitors, `robots.txt` keeps crawlers off `/api/`, an
  unhandled promise rejection no longer ends the server, and CI smoke-tests
  the production server (Im-6, #7).
