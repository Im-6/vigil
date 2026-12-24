import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { build, preview } from 'vite';
import {
  IMMUTABLE_CACHE_CONTROL,
  acceptedEncodings,
  isHashedAsset,
  precompressDirectory,
  precompressPlugin,
  productionAssetsPlugin,
} from '../../build/productionAssets.js';
import { PRODUCTION_HEADERS } from '../../build/vite.js';
import { healthPlugin } from '../../server/standalone/health.js';
import { apiNotFoundPlugin } from '../../server/standalone/api-not-found.js';
import { makeFixtureRoot } from './fixtureRoot.mjs';

function rawGet(port, target, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: target,
        method,
        headers: { host: `localhost:${port}`, ...headers },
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
    req.on('error', reject);
    req.end();
  });
}

test('Accept-Encoding is read with weights, preferring Brotli', () => {
  assert.deepEqual(acceptedEncodings('gzip, deflate, br, zstd'), [
    'br',
    'gzip',
  ]);
  assert.deepEqual(acceptedEncodings('gzip'), ['gzip']);
  assert.deepEqual(acceptedEncodings('br;q=0, gzip;q=0.5'), ['gzip']);
  assert.deepEqual(acceptedEncodings('*'), ['br', 'gzip']);
  assert.deepEqual(acceptedEncodings('*;q=0, gzip'), ['gzip']);
  assert.deepEqual(acceptedEncodings('identity'), []);
  assert.deepEqual(acceptedEncodings(undefined), []);
  assert.deepEqual(acceptedEncodings('br;q=nope'), []);
});

test('only fingerprinted files under /assets/ are cached for a year', () => {
  assert.equal(isHashedAsset('/assets/index-hNbxNPO3.js'), true);
  assert.equal(isHashedAsset('/assets/workers/cog-AbC_12-x.js'), true);
  assert.equal(isHashedAsset('/assets/names-DA56NpEe.json'), true);
  assert.equal(isHashedAsset('/assets/plain.js'), false);
  assert.equal(isHashedAsset('/cesium/Cesium.js'), false);
  assert.equal(isHashedAsset('/index.html'), false);
  assert.equal(isHashedAsset('/vigil-offline-boot.js'), false);
});

test('precompression writes smaller .br and .gz copies of compressible files only', async (t) => {
  const dir = await makeFixtureRoot('gev-precompress-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  const big = 'export const words = "' + 'globe '.repeat(4000) + '";\n';
  await mkdir(path.join(dir, 'nested'), { recursive: true });
  await writeFile(path.join(dir, 'nested', 'app-abcdefgh.js'), big);
  await writeFile(path.join(dir, 'tiny.js'), 'export {};\n');
  await writeFile(path.join(dir, 'photo.png'), Buffer.alloc(8192, 7));
  const totals = await precompressDirectory(dir);
  assert.equal(totals.files, 1);
  const names = (await readdir(dir, { recursive: true })).sort();
  assert.deepEqual(names, [
    'nested',
    'nested/app-abcdefgh.js',
    'nested/app-abcdefgh.js.br',
    'nested/app-abcdefgh.js.gz',
    'photo.png',
    'tiny.js',
  ]);
  const br = await readFile(path.join(dir, 'nested', 'app-abcdefgh.js.br'));
  const gz = await readFile(path.join(dir, 'nested', 'app-abcdefgh.js.gz'));
  assert.equal(zlib.brotliDecompressSync(br).toString(), big);
  assert.equal(zlib.gunzipSync(gz).toString(), big);
});

test('the preview server sends precompressed, long-cached assets and a health answer', async (t) => {
  const root = await makeFixtureRoot('gev-production-assets-');
  t.after(() => rm(root, { recursive: true, force: true }));
  const source =
    'console.log(' + JSON.stringify('vigil '.repeat(3000)) + ');\n';
  await writeFile(path.join(root, 'main.js'), source);
  await writeFile(
    path.join(root, 'index.html'),
    '<!doctype html><title>Fixture</title><script type="module" src="/main.js"></script>',
  );
  const base = {
    root,
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'silent',
  };
  await build({ ...base, plugins: [precompressPlugin()] });
  const assets = await readdir(path.join(root, 'dist', 'assets'));
  const script = assets.find((name) => name.endsWith('.js'));
  assert.ok(script && assets.includes(`${script}.br`), assets.join(', '));
  const built = await readFile(path.join(root, 'dist', 'assets', script));

  const server = await preview({
    ...base,
    plugins: [productionAssetsPlugin(), healthPlugin(), apiNotFoundPlugin()],
    preview: { host: '127.0.0.1', port: 0, headers: PRODUCTION_HEADERS },
  });
  t.after(() => server.close());
  const { port } = server.httpServer.address();
  const url = `/assets/${script}`;

  const br = await rawGet(port, url, { 'accept-encoding': 'gzip, br' });
  assert.equal(br.status, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.headers['cache-control'], IMMUTABLE_CACHE_CONTROL);
  assert.equal(br.headers['vary'], 'Accept-Encoding');
  assert.match(br.headers['content-type'], /^text\/javascript/);
  assert.equal(
    br.headers['content-security-policy'],
    PRODUCTION_HEADERS['Content-Security-Policy'],
  );
  assert.equal(
    br.headers['strict-transport-security'],
    PRODUCTION_HEADERS['Strict-Transport-Security'],
  );
  assert.deepEqual(zlib.brotliDecompressSync(br.body), built);

  const gz = await rawGet(port, url, { 'accept-encoding': 'gzip' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.deepEqual(zlib.gunzipSync(gz.body), built);

  // No encoding accepted: Vite's own static server answers, still long-cached.
  const plain = await rawGet(port, url);
  assert.equal(plain.status, 200);
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.headers['cache-control'], IMMUTABLE_CACHE_CONTROL);
  assert.deepEqual(plain.body, built);

  const again = await rawGet(port, url, {
    'accept-encoding': 'br',
    'if-none-match': br.headers.etag,
  });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);

  const head = await rawGet(port, url, { 'accept-encoding': 'br' }, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-length'], br.headers['content-length']);
  assert.equal(head.body.length, 0);

  // The document stays revalidated on every visit.
  const page = await rawGet(port, '/', { 'accept-encoding': 'br' });
  assert.equal(page.status, 200);
  assert.equal(page.headers['cache-control'], 'no-cache');

  // A path that climbs out of the build never reaches a file outside it.
  for (const target of [
    '/assets/../../main.js',
    '/assets/%2e%2e/%2e%2e/main.js',
    '/assets/..%2f..%2fmain.js',
  ]) {
    const res = await rawGet(port, target, { 'accept-encoding': 'br' });
    assert.notEqual(res.headers['content-encoding'], 'br', target);
    assert.ok(!res.body.includes('vigil vigil'), target);
  }

  const health = await rawGet(port, '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.headers['cache-control'], 'no-store');
  const answer = JSON.parse(health.body.toString());
  assert.equal(answer.status, 'ok');
  assert.ok(Number.isInteger(answer.uptimeSeconds));
  assert.equal((await rawGet(port, '/api/health', {}, 'POST')).status, 405);
  assert.equal((await rawGet(port, '/api/healthz')).status, 404);
});
