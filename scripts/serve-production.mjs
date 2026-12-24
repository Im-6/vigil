#!/usr/bin/env node
/**
 * Production server — `npm start`, and the Docker image's default target.
 *
 * `npm run dev` serves source files through Vite's development server: every
 * module is transformed on request, the client carries the hot-reload socket,
 * and the first visitor after a restart waits for dependency optimisation.
 * That is right for working on VIGIL and wrong for a public site.
 *
 * This serves the optimised `npm run build` output from `dist/` with Vite's
 * preview server instead. The API providers (ADS-B, AIS, Overpass, ...) install
 * on the preview server too (`configurePreviewServer`), with the same Host
 * allowlist, CSP and rate limits as in development. What stays development-only
 * is the in-browser Provider Settings panel (POWER UP), which writes `.env`:
 * a deployment sets its keys in the host's environment instead.
 *
 * HOST and PORT come from the environment. Without HOST it listens on
 * loopback, except on Render (RENDER is set there), where a service must bind
 * every interface to receive traffic.
 */
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDirectInvocation } from './pinokio-install.mjs';

const MODULE_PATH = fileURLToPath(import.meta.url);
const ROOT = realpathSync(path.resolve(path.dirname(MODULE_PATH), '..'));

/**
 * The interface the production server binds. An explicit HOST always wins;
 * otherwise loopback, or every interface on Render.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
export function productionHost(env = process.env) {
  const explicit = String(env.HOST ?? '').trim();
  if (explicit) return explicit;
  return String(env.RENDER ?? '').trim() ? '0.0.0.0' : 'localhost';
}

/**
 * Why the server cannot start, or null. A missing build is the usual mistake
 * (a start command run without the build command), so it names the fix.
 * @param {string} root Repository root.
 * @param {(file: string) => boolean} [exists]
 * @returns {string|null}
 */
export function missingBuildMessage(root, exists = existsSync) {
  if (exists(path.join(root, 'dist', 'index.html'))) return null;
  return (
    '[VIGIL] No production build in dist/. Run `npm run build` first ' +
    '(on Render: set the build command to `npm ci --include=dev && npm run build`).'
  );
}

/**
 * A public server keeps serving when one request's promise rejects unhandled:
 * Node would otherwise end the process, and every visitor would wait out a
 * restart (about a minute on Render's free instance). The rejection is
 * logged. An uncaught exception still ends the process, as it should, since
 * the server's state can no longer be trusted.
 * @param {NodeJS.Process} [proc]
 * @param {Pick<Console, 'error'>} [log]
 */
export function keepServingOnUnhandledRejection(proc = process, log = console) {
  proc.on('unhandledRejection', (reason) => {
    const detail =
      reason instanceof Error ? reason.stack || reason.message : String(reason);
    log.error(`[VIGIL] Unhandled promise rejection: ${detail}`);
  });
}

async function start() {
  const missing = missingBuildMessage(ROOT);
  if (missing) {
    console.error(missing);
    process.exitCode = 1;
    return;
  }
  keepServingOnUnhandledRejection();
  // The config factory reads HOST (server/standalone/vite.config.js).
  process.env.HOST = productionHost(process.env);
  const { preview } = await import('vite');
  const server = await preview({ root: ROOT, preview: { strictPort: true } });
  server.printUrls();
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, async () => {
      await server.close();
      process.exit(0);
    });
  }
}

if (isDirectInvocation(process.argv[1], MODULE_PATH)) {
  start().catch((error) => {
    console.error(
      `[VIGIL] Production server failed to start: ${error.message}`,
    );
    process.exitCode = 1;
  });
}
