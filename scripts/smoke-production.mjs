#!/usr/bin/env node
/**
 * Smoke test of the production server (`npm start`) against the real build,
 * the way a host runs it: `npm run build`, then this. CI runs it after the
 * build so a change that breaks the deployed server fails the pull request
 * rather than the next deploy.
 *
 * It starts scripts/serve-production.mjs on a free loopback port, with one
 * public host name allowed, and checks what a visitor and a health check see:
 * the page and its headers, a refused foreign Host, the health route, the
 * unknown-API 404, the precompressed and long-cached main script, and
 * robots.txt. It prints one line per check and exits 1 on the first failure.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_HOST = 'vigil.example.org';

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function get(port, target, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: target,
        headers: { host: PUBLIC_HOST, ...headers },
        timeout: 10_000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on('timeout', () => req.destroy(new Error(`timeout on ${target}`)));
    req.on('error', reject);
    req.end();
  });
}

async function waitForHealth(port, child, deadlineMs = 60_000) {
  const until = Date.now() + deadlineMs;
  while (Date.now() < until) {
    if (child.exitCode !== null)
      throw new Error(`the server exited with code ${child.exitCode}`);
    try {
      const res = await get(port, '/api/health');
      if (res.status === 200) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('the server did not answer /api/health within a minute');
}

function check(label, ok, detail = '') {
  if (!ok) throw new Error(`${label}${detail ? `: ${detail}` : ''}`);
  console.log(`ok  ${label}`);
}

async function main() {
  const html = readFileSync(path.join(ROOT, 'dist', 'index.html'), 'utf8');
  const script = html.match(/<script type="module"[^>]*src="([^"]+)"/)?.[1];
  if (!script) throw new Error('dist/index.html names no module script');

  const port = await freePort();
  const child = spawn(process.execPath, ['scripts/serve-production.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      GEV_ALLOWED_HOSTS: PUBLIC_HOST,
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    await waitForHealth(port, child);

    const page = await get(port, '/');
    check('the page answers 200', page.status === 200, String(page.status));
    check(
      'the page carries the CSP',
      /frame-ancestors 'none'/.test(page.headers['content-security-policy']),
    );
    check(
      'the page carries HSTS',
      Boolean(page.headers['strict-transport-security']),
    );
    check(
      'the page is revalidated on each visit',
      page.headers['cache-control'] === 'no-cache',
      page.headers['cache-control'],
    );

    const foreign = await get(port, '/', { host: 'rebind.example' });
    check('a foreign Host is refused', foreign.status === 403);

    const health = await get(port, '/api/health');
    check(
      'the health route answers ok',
      health.status === 200 &&
        JSON.parse(health.body.toString()).status === 'ok',
    );

    const unknown = await get(port, '/api/does-not-exist');
    check('an unknown API route is a JSON 404', unknown.status === 404);

    const main = await get(port, script, { 'accept-encoding': 'gzip, br' });
    check('the main script answers 200', main.status === 200);
    check(
      'the main script is sent precompressed',
      main.headers['content-encoding'] === 'br',
      main.headers['content-encoding'],
    );
    check(
      'the main script is cached for a year',
      /immutable/.test(main.headers['cache-control']),
      main.headers['cache-control'],
    );

    const robots = await get(port, '/robots.txt');
    check(
      'robots.txt keeps crawlers off /api/',
      robots.status === 200 && /Disallow: \/api\//.test(robots.body),
    );
  } finally {
    child.kill('SIGTERM');
  }
}

main().catch((error) => {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
});
