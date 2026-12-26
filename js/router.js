// =====================================================================
// ORBITO — HASH ROUTER (js/router.js)
// Lightweight hash-based router for static hosts (no server config).
// Supports dynamic params like #/u/:username and #/post/:id.
// =====================================================================

const routes = [];
let currentCleanup = null;
let onNotFound = () => {};

function compilePattern(pattern) {
  const keys = [];
  const escaped = pattern
    .replace(/\//g, '\\/')
    .replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
      keys.push(key);
      return '([^/]+)';
    });
  return { regex: new RegExp(`^${escaped}$`), keys };
}

/**
 * Register a route handler. Handler receives ({ params, query, path })
 * and may return a cleanup function executed before the next route renders.
 */
export function addRoute(pattern, handler) {
  const { regex, keys } = compilePattern(pattern);
  routes.push({ pattern, regex, keys, handler });
}

export function setNotFound(handler) {
  onNotFound = handler;
}

export function parseHash() {
  const raw = window.location.hash || '#/home';
  const cleaned = raw.startsWith('#') ? raw.slice(1) : raw;
  const [pathPart, queryPart = ''] = cleaned.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const query = Object.fromEntries(new URLSearchParams(queryPart).entries());
  return { path: normalized, query };
}

export function navigate(path, { replace = false } = {}) {
  const target = path.startsWith('#') ? path : `#${path.startsWith('/') ? path : `/${path}`}`;
  if (replace) {
    window.history.replaceState(null, '', target);
    resolveRoute();
  } else if (window.location.hash === target) {
    resolveRoute();
  } else {
    window.location.hash = target;
  }
}

export function goBack(fallback = '/home') {
  if (window.history.length > 1) {
    window.history.back();
  } else {
    navigate(fallback);
  }
}

export function getPostShareUrl(postId) {
  return `${window.location.origin}${window.location.pathname}#/post/${encodeURIComponent(postId)}`;
}

export async function resolveRoute() {
  if (typeof currentCleanup === 'function') {
    try {
      currentCleanup();
    } catch (err) {
      console.error('[orbito:router] cleanup error:', err);
    }
    currentCleanup = null;
  }

  const { path, query } = parseHash();

  for (const route of routes) {
    const match = route.regex.exec(path);
    if (match) {
      const params = {};
      route.keys.forEach((key, idx) => {
        params[key] = decodeURIComponent(match[idx + 1]);
      });
      try {
        const result = await route.handler({ params, query, path });
        if (typeof result === 'function') {
          currentCleanup = result;
        }
      } catch (err) {
        console.error('[orbito:router] route handler error:', err);
      }
      return;
    }
  }

  onNotFound({ path, query });
}

export function startRouter() {
  window.addEventListener('hashchange', resolveRoute);
  resolveRoute();
}
