import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  missingBuildMessage,
  productionHost,
} from '../../scripts/serve-production.mjs';

const read = (file) =>
  readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

test('the production server binds loopback unless told otherwise, and every interface on Render', () => {
  assert.equal(productionHost({}), 'localhost');
  assert.equal(productionHost({ HOST: '  ' }), 'localhost', 'a blank HOST is unset');
  assert.equal(productionHost({ RENDER: 'true' }), '0.0.0.0');
  assert.equal(productionHost({ HOST: '127.0.0.1', RENDER: 'true' }), '127.0.0.1', 'HOST wins');
  assert.equal(productionHost({ HOST: '0.0.0.0' }), '0.0.0.0');
});

test('a missing build is named with its fix instead of a bare Vite error', () => {
  const root = path.join('/', 'srv', 'vigil');
  assert.equal(missingBuildMessage(root, () => true), null);
  const seen = [];
  const message = missingBuildMessage(root, (file) => {
    seen.push(file);
    return false;
  });
  assert.deepEqual(seen, [path.join(root, 'dist', 'index.html')]);
  assert.match(message, /npm run build/);
});

test('npm start serves the production build, and Docker builds one by default', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.start, 'node scripts/serve-production.mjs');
  assert.equal(pkg.scripts.build, 'vite build');

  const dockerfile = read('Dockerfile');
  const stages = [...dockerfile.matchAll(/^FROM\s+\S+\s+AS\s+(\S+)/gim)].map((m) => m[1]);
  assert.deepEqual(stages, ['base', 'dev', 'production']);
  // The last stage is what `docker build .` (and Render) produce.
  const production = dockerfile.slice(dockerfile.search(/^FROM\s+\S+\s+AS\s+production/im));
  assert.match(production, /RUN npm run build/);
  assert.match(production, /CMD \["node", "scripts\/serve-production\.mjs"\]/);
  // Browser keys are compiled in at build time, so they arrive as build args.
  for (const name of ['GOOGLE_MAPS_API_KEY', 'CESIUM_ION_TOKEN', 'MAPILLARY_CLIENT_TOKEN', 'PHOTON_URL']) {
    assert.match(production, new RegExp(`^ARG ${name}$`, 'm'), name);
  }
  const dev = dockerfile.slice(
    dockerfile.search(/^FROM\s+\S+\s+AS\s+dev/im),
    dockerfile.search(/^FROM\s+\S+\s+AS\s+production/im),
  );
  assert.match(dev, /CMD \["node", "scripts\/docker-start\.mjs"\]/);

  // compose stays the development setup: bind-mounted checkout, dev server.
  assert.match(read('compose.yaml'), /^\s+target: dev$/m);
});
