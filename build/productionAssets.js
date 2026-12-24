/**
 * Production asset delivery for the preview server (`npm start`).
 *
 * Vite's preview server compresses every response on the fly and sends every
 * file with `Cache-Control: no-cache`. On a small host (Render's free instance
 * has a tenth of a CPU) that means each visit gzips the ~13 MB of script the
 * globe loads again, and each return visit revalidates every file. Two plugins
 * remove that work:
 *
 *   precompressPlugin       at build time, writes a Brotli (`.br`) and a gzip
 *                           (`.gz`) copy next to each compressible file in the
 *                           output directory.
 *   productionAssetsPlugin  on the preview server, answers a request for such
 *                           a file with its precompressed copy when the browser
 *                           accepts that encoding, and marks content-hashed
 *                           files under `/assets/` as cacheable for a year.
 *                           Their names change whenever their content does, so
 *                           a cached copy is never stale.
 *
 * Neither changes the development server.
 */
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);

/** Files worth compressing, with the type they are served as. */
export const COMPRESSIBLE_TYPES = Object.freeze({
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
});

/** Below this size the encoding headers cost more than they save. */
export const MIN_COMPRESS_BYTES = 1024;

/** A year: the longest lifetime browsers honour for `max-age`. */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const ENCODINGS = Object.freeze([
  { name: 'br', suffix: '.br' },
  { name: 'gzip', suffix: '.gz' },
]);

/**
 * Whether a path under the output directory names a file Vite fingerprinted:
 * `/assets/<name>-<hash>.<ext>`. Only those are safe to cache for a year.
 * @param {string} pathname URL path, already decoded.
 */
export function isHashedAsset(pathname) {
  return /^\/assets\/(?:[^/]+\/)*[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(
    String(pathname),
  );
}

/**
 * The encodings a request accepts, from its Accept-Encoding header, in the
 * order the server prefers them (Brotli first). `q=0` refuses an encoding.
 * @param {string|undefined} header
 * @returns {string[]}
 */
export function acceptedEncodings(header) {
  const accepted = new Map();
  for (const part of String(header ?? '').split(',')) {
    const [token, ...params] = part.trim().toLowerCase().split(';');
    if (!token) continue;
    const q = params
      .map((param) => param.trim())
      .find((param) => param.startsWith('q='));
    const weight = q === undefined ? 1 : Number(q.slice(2));
    accepted.set(token, Number.isFinite(weight) ? weight : 0);
  }
  const wildcard = accepted.get('*');
  return ENCODINGS.map(({ name }) => name).filter((name) => {
    const weight = accepted.has(name) ? accepted.get(name) : wildcard;
    return weight !== undefined && weight > 0;
  });
}

/** Every file under a directory, as absolute paths. */
async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath ?? entry.path, entry.name));
}

/** Runs `task` over `items`, at most `limit` at a time. */
async function eachLimited(items, limit, task) {
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) await task(items[next++]);
    },
  );
  await Promise.all(workers);
}

/**
 * Writes `.br` and `.gz` copies of every compressible file under `dir` that
 * is at least MIN_COMPRESS_BYTES and that a copy makes smaller.
 * @param {string} dir
 * @returns {Promise<{ files: number, bytesIn: number, bytesBr: number }>}
 */
export async function precompressDirectory(dir, { concurrency = 4 } = {}) {
  const files = (await listFiles(dir)).filter(
    (file) => path.extname(file).toLowerCase() in COMPRESSIBLE_TYPES,
  );
  const totals = { files: 0, bytesIn: 0, bytesBr: 0 };
  await eachLimited(files, concurrency, async (file) => {
    const body = await readFile(file);
    if (body.length < MIN_COMPRESS_BYTES) return;
    const [br, gz] = await Promise.all([
      brotli(body, {
        params: {
          // 9 keeps a full build quick; 11 saves ~8% more for ~15x the time.
          [zlib.constants.BROTLI_PARAM_QUALITY]: 9,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length,
        },
      }),
      gzip(body, { level: 9 }),
    ]);
    let wrote = false;
    if (br.length < body.length) {
      await writeFile(`${file}.br`, br);
      totals.bytesBr += br.length;
      wrote = true;
    }
    if (gz.length < body.length) {
      await writeFile(`${file}.gz`, gz);
      wrote = true;
    }
    if (wrote) {
      totals.files += 1;
      totals.bytesIn += body.length;
    }
  });
  return totals;
}

/**
 * Build plugin: precompresses the output directory once every other plugin
 * has written to it (vite-plugin-cesium copies Cesium in its own closeBundle).
 */
export function precompressPlugin() {
  let outDir = '';
  let logger = null;
  return {
    name: 'vigil-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      logger = config.logger;
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        const totals = await precompressDirectory(outDir);
        logger?.info(
          `precompressed ${totals.files} files: ${(totals.bytesIn / 1e6).toFixed(1)} MB to ${(totals.bytesBr / 1e6).toFixed(1)} MB (brotli)`,
        );
      },
    },
  };
}

/** The decoded URL path of a request, or null when it cannot name a file. */
function requestPath(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(
      new URL(String(url || '/'), 'http://localhost').pathname,
    );
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.split('/').some((part) => part === '..' || part.startsWith('.')))
    return null;
  return pathname;
}

/**
 * Sets `Cache-Control` for a hashed asset however later middleware answers,
 * so Vite's static server keeps its `no-cache` for everything else.
 */
function pinCacheControl(res, value) {
  const setHeader = res.setHeader.bind(res);
  res.setHeader = (name, header) =>
    String(name).toLowerCase() === 'cache-control'
      ? setHeader(name, value)
      : setHeader(name, header);
  setHeader('Cache-Control', value);
}

/**
 * Preview-server plugin: serves precompressed copies and long-lived caching.
 * It installs before Vite's own compression and static file middleware.
 */
export function productionAssetsPlugin() {
  return {
    name: 'vigil-production-assets',
    configurePreviewServer(server) {
      const { config } = server;
      const distDir = path.resolve(config.root, config.build.outDir);
      const headers = config.preview.headers ?? {};

      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const pathname = requestPath(req.url);
        if (!pathname) return next();
        const hashed = isHashedAsset(pathname);
        if (hashed) pinCacheControl(res, IMMUTABLE_CACHE_CONTROL);

        const type = COMPRESSIBLE_TYPES[path.extname(pathname).toLowerCase()];
        if (!type) return next();
        const file = path.join(distDir, pathname);
        if (!file.startsWith(distDir + path.sep)) return next();

        for (const encoding of acceptedEncodings(
          req.headers['accept-encoding'],
        )) {
          const { suffix } = ENCODINGS.find(({ name }) => name === encoding);
          let info;
          try {
            info = await stat(file + suffix);
          } catch {
            continue;
          }
          if (!info.isFile()) continue;
          const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}-${encoding}"`;
          for (const [name, value] of Object.entries(headers))
            res.setHeader(name, value);
          res.setHeader('Content-Type', type);
          res.setHeader('Content-Encoding', encoding);
          res.setHeader('Vary', 'Accept-Encoding');
          res.setHeader('ETag', etag);
          res.setHeader('Last-Modified', info.mtime.toUTCString());
          if (!hashed) res.setHeader('Cache-Control', 'no-cache');
          if (req.headers['if-none-match'] === etag) {
            res.statusCode = 304;
            res.end();
            return;
          }
          res.setHeader('Content-Length', String(info.size));
          res.statusCode = 200;
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const stream = createReadStream(file + suffix);
          stream.on('error', () => res.destroy());
          stream.pipe(res);
          return;
        }
        next();
      });
    },
  };
}
