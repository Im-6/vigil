/**
 * `GET /api/health`: a cheap liveness answer for uptime monitors and a host's
 * health check. It reads no upstream and no key, so it says only that this
 * process is serving: `{ "status": "ok", "uptimeSeconds": n }`, never cached.
 * Install before the unknown-API 404.
 */
export function healthPlugin({ uptime = () => process.uptime() } = {}) {
  const install = (server) => {
    server.middlewares.use((req, res, next) => {
      const pathname = String(req.url || '').split('?')[0];
      if (pathname !== '/api/health') return next();
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
        res.end();
        return;
      }
      const body = JSON.stringify({
        status: 'ok',
        uptimeSeconds: Math.floor(uptime()),
      });
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Content-Length': Buffer.byteLength(body),
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  };
  return {
    name: 'vigil-health',
    configureServer: install,
    configurePreviewServer: install,
  };
}
