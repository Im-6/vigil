/*
 * VIGIL offline / air-gapped boot (fork addition).
 *
 * A classic script, first in <head>, so it runs before the stylesheet and
 * font <link>s are parsed and before any module code. When offline mode is on
 * (localStorage "vigil.offline" = "1", or ?offline=1 in the address):
 *
 *  1. It adds a Content Security Policy that only allows this origin. Every
 *     resource the page asks for after this point — Google Fonts, map tiles,
 *     terrain, feeds, embeds — is refused by the browser before a request
 *     leaves the machine. (The server's own CSP still applies too; browsers
 *     enforce both.)
 *  2. It wraps fetch, XMLHttpRequest, WebSocket, EventSource and sendBeacon so
 *     that calls to this origin's /api/ provider proxies — which would make
 *     the server reach the internet on the page's behalf — are refused as
 *     well. Only on-premises routes in ALLOWED_API stay open.
 *  3. It counts every refusal (window.__vigilOffline) so the HUD can prove
 *     that nothing got out.
 *
 * Turning the mode on or off reloads the page (src/offline/state.js): a
 * policy cannot be lifted from a page once it is in force.
 */
(function () {
  'use strict';
  var KEY = 'vigil.offline';
  var on = false;
  try {
    var query = new URLSearchParams(location.search).get('offline');
    if (query === '1') localStorage.setItem(KEY, '1');
    if (query === '0') localStorage.removeItem(KEY);
    on = localStorage.getItem(KEY) === '1';
  } catch (error) {
    on = false;
  }
  if (!on) {
    // Online: add the third-party font links index.html holds inert in
    // <template id="vigil-online-head"> (kept out of the preload scanner's
    // reach so offline mode can stop them).
    var held = document.getElementById('vigil-online-head');
    if (held && held.content)
      document.head.appendChild(held.content.cloneNode(true));
    return;
  }

  /** On-premises API routes that never leave the machine (local SDR receivers). */
  var ALLOWED_API = ['/api/local-receivers'];
  // The server mounts /api by its router's rule: the prefix in any letter
  // case, followed by the end, "/" or "." (build/vite.js isApiPath). The
  // guard matches the same way, so /API/flights cannot slip past it.
  var API_PATH = /^\/api(?:$|[/.])/i;

  var state = { on: true, blocked: 0, recent: [] };
  window.__vigilOffline = state;
  document.documentElement.setAttribute('data-offline', '');

  function note(kind, target) {
    state.blocked += 1;
    state.recent.push(kind + ' ' + String(target).slice(0, 160));
    if (state.recent.length > 50) state.recent.shift();
    try {
      window.dispatchEvent(new CustomEvent('vigil:offline-blocked'));
    } catch (error) {
      /* old browsers */
    }
  }

  // 1. Same-origin-only policy, before anything else in <head> is parsed.
  var csp = document.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-eval' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
  document.head.appendChild(csp);
  document.addEventListener('securitypolicyviolation', function (event) {
    note('csp', event.blockedURI || event.violatedDirective);
  });

  // 2. Refuse anything that is not this origin, and this origin's proxies.
  function refused(url) {
    var target;
    try {
      target = new URL(String(url), location.href);
    } catch (error) {
      return false;
    }
    if (target.protocol === 'data:' || target.protocol === 'blob:')
      return false;
    if (target.origin !== location.origin) return true;
    var pathname = target.pathname.toLowerCase();
    if (!API_PATH.test(pathname)) return false;
    for (var i = 0; i < ALLOWED_API.length; i += 1) {
      var allowed = ALLOWED_API[i];
      if (
        pathname === allowed ||
        pathname.indexOf(allowed + '/') === 0 ||
        pathname.indexOf(allowed + '?') === 0
      )
        return false;
    }
    return true;
  }
  var urlOf = function (input) {
    return input && typeof input === 'object' && 'url' in input
      ? input.url
      : input;
  };

  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input, init) {
      var url = urlOf(input);
      if (refused(url)) {
        note('fetch', url);
        return Promise.reject(new TypeError('Offline mode: request blocked'));
      }
      return nativeFetch.call(this, input, init);
    };
  }

  var XHR = window.XMLHttpRequest;
  if (XHR) {
    var open = XHR.prototype.open;
    var send = XHR.prototype.send;
    XHR.prototype.open = function (method, url) {
      this.__vigilRefused = refused(url) ? String(url) : null;
      return open.apply(this, arguments);
    };
    XHR.prototype.send = function () {
      if (this.__vigilRefused) {
        note('xhr', this.__vigilRefused);
        var xhr = this;
        setTimeout(function () {
          xhr.dispatchEvent(new ProgressEvent('error'));
          xhr.dispatchEvent(new ProgressEvent('loadend'));
        }, 0);
        return undefined;
      }
      return send.apply(this, arguments);
    };
  }

  function guardSocket(name) {
    var Native = window[name];
    if (!Native) return;
    var Guarded = function (url, options) {
      if (refused(String(url).replace(/^ws/, 'http'))) {
        note(name, url);
        throw new DOMException(
          'Offline mode: connection blocked',
          'SecurityError',
        );
      }
      return new Native(url, options);
    };
    Guarded.prototype = Native.prototype;
    for (var key in Native) Guarded[key] = Native[key];
    ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(function (k) {
      if (k in Native) Guarded[k] = Native[k];
    });
    window[name] = Guarded;
  }
  guardSocket('WebSocket');
  guardSocket('EventSource');

  if (navigator.sendBeacon) {
    var beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) {
      if (refused(url)) {
        note('beacon', url);
        return false;
      }
      return beacon(url, data);
    };
  }
})();
