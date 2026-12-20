'use strict';

// Loopback only. A trusted same-host TLS proxy can front a single public origin.
const http = require('node:http');
const https = require('node:https');
const { randomBytes } = require('node:crypto');
const { constants, openSync, fstatSync, readFileSync, closeSync } = require('node:fs');
const { join } = require('node:path');

const HOST = '127.0.0.1';
const CALLBACK = '/auth/linkedin/callback';
const SCOPES = new Map([['connections', 'r_1st_connections'], ['profile', 'openid profile']]);
const ASSETS = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/style.css', 'style.css'],
  ['/app.js', 'app.js'], ['/csv.js', 'csv.js'], ['/demo.js', 'demo.js'], ['/archive.js', 'archive.js'],
  ['/contacts.js', 'contacts.js'], ['/network.js', 'network.js'], ['/visual.js', 'visual.js'],
  ['/storage.js', 'storage.js'], ['/sw.js', 'sw.js'], ['/manifest.webmanifest', 'manifest.webmanifest'],
  ['/logo.png', 'logo.png'], ['/privacy.html', 'privacy.html']
]);
const TYPES = {
  html: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  webmanifest: 'application/manifest+json',
  png: 'image/png'
};
const nonce = () => randomBytes(32).toString('base64url');
const error = (res, status, message) => json(res, status, { error: message });

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

function serve(res, root, asset) {
  let fd;
  try {
    // The allowlist contains only leaf names. Open the exact file without following links.
    if (!constants.O_NOFOLLOW) throw new Error('Unsupported filesystem');
    fd = openSync(join(root, asset), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) throw new Error('Unsupported file');
    const body = readFileSync(fd);
    const ext = asset.split('.').pop();
    const mime = TYPES[ext];
    res.writeHead(200, { 'Content-Type': ext === 'png' ? mime : mime + '; charset=utf-8' });
    res.end(body);
  } catch {
    error(res, 404, 'Asset unavailable.');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function localName(field) {
  if (!field?.localized) return '';
  const locale = field.preferredLocale;
  const preferred = locale && field.localized[locale.language + '_' + locale.country];
  const name = preferred || Object.values(field.localized).find(v => typeof v === 'string' && v.trim());
  return typeof name === 'string' ? name.trim() : '';
}

async function connections(fetchImpl, session, active, res) {
  const rows = [];
  let total, start = 0;
  // Build each page locally. Never follow a link returned by a remote service.
  for (let page = 0; page < 600; page++) {
    if (!active()) return error(res, 401, 'Reconnect to LinkedIn.');
    const url = 'https://api.linkedin.com/v2/connections?q=viewer&projection=(elements(*(to~)),paging)&start=' + start + '&count=50';
    const response = await fetchImpl(url, {
      headers: { Authorization: 'Bearer ' + session.token, Accept: 'application/json' },
      signal: AbortSignal.timeout(20000), redirect: 'error'
    });
    if (response.status === 401) {
      session.expires = 0;
      return error(res, 401, 'LinkedIn session expired. Reconnect to continue.');
    }
    if (response.status === 403) return error(res, 403, 'LinkedIn denied connections access. Check app approval or import a CSV.');
    if (response.status === 429) return error(res, 429, 'LinkedIn rate limit reached. Try again later.');
    if (!response.ok) break;
    const { elements, paging } = await response.json();
    if (!Array.isArray(elements) || !Number.isSafeInteger(paging?.total) ||
        paging.total < 0 || (paging.start !== undefined && paging.start !== start)) break;
    total = paging.total;
    for (const item of elements) {
      const person = item?.['to~'];
      const name = [localName(person?.firstName), localName(person?.lastName)].filter(Boolean).join(' ');
      if (name) rows.push([name, '', '', '', '', 0, []]);
    }
    if (!active()) return error(res, 401, 'Reconnect to LinkedIn.');
    start += elements.length;
    if (start >= total) return json(res, 200, { rows, total });
    if (elements.length === 0) break;
  }
  return error(res, 502, 'Could not complete the connection list. Try a CSV import.');
}

function getOrigin(port, tls, publicOrigin) {
  if (!publicOrigin) return new URL((tls ? 'https://' : 'http://') + HOST + ':' + port);
  const url = new URL(publicOrigin);
  if (tls || url.protocol !== 'https:' || publicOrigin !== url.origin ||
      !/^[a-z0-9.-]+$/.test(url.hostname) || url.hostname.endsWith('.')) {
    throw new Error('Expected one canonical public HTTPS origin with proxy TLS termination.');
  }
  return url;
}

async function readDisplayName(fetchImpl, token) {
  const info = await fetchImpl('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
    signal: AbortSignal.timeout(15000), redirect: 'error'
  });
  if (!info.ok) return '';
  const { name, given_name, family_name } = await info.json();
  const clean = value => typeof value === 'string' ? value.trim() : '';
  return (clean(name) || [clean(given_name), clean(family_name)].filter(Boolean).join(' ')).slice(0, 200);
}

function scopeSet(value) {
  return value.replace(/%20|%2C|[,+]/gi, ' ').trim().split(/\s+/).sort().join(' ');
}

function createHandler({ port, tls = false, publicOrigin, mode = 'connections', clientId, clientSecret,
  root = __dirname, fetchImpl = fetch, now = Date.now }) {
  const origin = getOrigin(port, tls, publicOrigin);
  const requiredScope = SCOPES.get(mode);
  if (!requiredScope) throw new Error('Unknown LINKEDIN_MODE.');
  const secure = origin.protocol === 'https:';
  const configured = Boolean(secure && clientId && clientSecret);
  const canReadConnections = configured && mode === 'connections';
  function status(session) {
    return {
      configured,
      connected: Boolean(session?.token || session?.profileName),
      profileName: session?.profileName || '',
      canReadConnections
    };
  }
  const callback = origin.origin + CALLBACK;
  const cookieName = '__Host-signal-' + port;
  const sessions = new Map();
  function setCookie(res, id, seconds) {
    res.setHeader('Set-Cookie', cookieName + '=' + id + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + seconds);
  }
  function add(res, values, seconds) {
    const id = nonce();
    sessions.set(id, { ...values, expires: now() + seconds * 1000 });
    setTimeout(() => sessions.delete(id), seconds * 1000).unref();
    setCookie(res, id, seconds);
  }
  async function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; form-action 'self'");
    const h = req.headers;
    const path = req.url.split('?')[0];
    const navigation = path === CALLBACK || path === '/auth/linkedin';
    // The proxy overwrites the protocol header, preserving Host. Neither
    // forwarded hosts nor request parameters can choose the redirect target.
    const landing = ASSETS.get(path)?.endsWith('.html') && h['sec-fetch-mode'] === 'navigate';
    if ((publicOrigin && h['x-forwarded-proto'] !== 'https') ||
        h.host !== origin.host || (h.origin !== undefined && h.origin !== origin.origin) ||
        (req.method === 'POST' && h.origin !== origin.origin) ||
        (!landing && path !== CALLBACK && h['sec-fetch-site'] && !['same-origin', 'none'].includes(h['sec-fetch-site'])) ||
        (navigation && h['sec-fetch-mode'] && h['sec-fetch-mode'] !== 'navigate')) {
      return error(res, 403, 'Unexpected origin or protocol.');
    }
    if (req.method !== (path === '/api/disconnect' ? 'POST' : 'GET')) return error(res, 405, 'Method unavailable.');
    if (ASSETS.has(path)) return serve(res, root, ASSETS.get(path));
    for (const [key, value] of sessions) if (value.expires <= now()) sessions.delete(key);
    const entry = (h.cookie || '').split(/;\s*/).find(v => v.startsWith(cookieName + '='));
    const id = entry?.slice(cookieName.length + 1);
    const session = sessions.get(id);
    if (path === '/api/status') return json(res, 200, status(session));
    if (path === '/api/disconnect') {
      sessions.delete(id);
      if (secure) setCookie(res, '', 0);
      return json(res, 200, status());
    }
    if (path === '/auth/linkedin') {
      if (!configured) return error(res, 503, 'LinkedIn integration is not configured. Import Connections.csv instead.');
      if (sessions.size >= 100) return error(res, 429, 'Too many sign-ins. Try again later.');
      sessions.delete(id);
      const state = nonce();
      add(res, { state }, 600);
      const params = new URLSearchParams({ response_type: 'code', scope: requiredScope, client_id: clientId, state, redirect_uri: callback });
      return redirect(res, 'https://www.linkedin.com/oauth/v2/authorization?' + params.toString().replace(/\+/g, '%20'));
    }
    if (path === CALLBACK) {
      const params = new URL(req.url, origin).searchParams;
      if (!configured || !session?.state || params.getAll('state').length !== 1 ||
          session.state !== params.get('state')) return redirect(res, '/?linked=0');
      sessions.delete(id); // Consume the one-time state before any asynchronous exchange.
      setCookie(res, '', 0);
      const code = params.get('code');
      if (!code || params.getAll('code').length !== 1 || params.has('error')) return redirect(res, '/?linked=0');
      const response = await fetchImpl('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({
          grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: callback
        })
      });
      if (!response.ok) return redirect(res, '/?linked=0');
      const { access_token: token, expires_in: ttl, scope } = await response.json();
      if (typeof token !== 'string' || !token || !Number.isSafeInteger(ttl) || ttl <= 0 ||
          (scope !== undefined && (typeof scope !== 'string' || scopeSet(scope) !== scopeSet(requiredScope)))) {
        return redirect(res, '/?linked=0');
      }
      if (mode === 'profile') {
        // Display only. Ignore ID tokens, retain no bearer token, and never
        // treat profile claims as an identity assertion or access control.
        const profileName = await readDisplayName(fetchImpl, token);
        if (!profileName) return redirect(res, '/?linked=0');
        add(res, { profileName }, Math.min(ttl, 3600));
      } else {
        add(res, { token }, Math.min(ttl, 3600));
      }
      return redirect(res, '/?linked=1');
    }
    if (path === '/api/connections') {
      if (mode === 'profile') return error(res, 403, 'Profile-only access cannot read connections. Import your LinkedIn export instead.');
      if (!session?.token) return error(res, 401, 'Connect LinkedIn or import your CSV first.');
      const active = () => sessions.get(id) === session && session.expires > now() && !res.destroyed;
      if (session.busy) return error(res, 409, 'A connection import is already running.');
      session.busy = true;
      try {
        return await connections(fetchImpl, session, active, res);
      } finally {
        session.busy = false;
      }
    }
    return error(res, 404, 'Unknown route.');
  }
  return (req, res) => handle(req, res).catch(() => {
    if (res.headersSent || res.destroyed) return;
    if (req.url.split('?')[0] === CALLBACK) return redirect(res, '/?linked=0');
    error(res, 502, 'Request failed. Please retry or import a CSV.');
  });
}

function main() {
  const env = process.env;
  const port = Number(env.PORT || '8787');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  const tls = Boolean(env.LINKEDIN_TLS_KEY || env.LINKEDIN_TLS_CERT);
  const publicOrigin = env.PUBLIC_ORIGIN;
  const handler = createHandler({
    port, tls, publicOrigin, mode: env.LINKEDIN_MODE,
    clientId: env.LINKEDIN_CLIENT_ID?.trim(), clientSecret: env.LINKEDIN_CLIENT_SECRET?.trim()
  });
  const server = tls ? https.createServer({
    key: readFileSync(env.LINKEDIN_TLS_KEY), cert: readFileSync(env.LINKEDIN_TLS_CERT), minVersion: 'TLSv1.2'
  }, handler) : http.createServer(handler);
  server.on('error', () => {
    console.error('Could not start the local server. Check the port and local permissions.');
    process.exitCode = 1;
  });
  server.listen(port, HOST, () => console.log('Dashboard at ' + getOrigin(port, tls, publicOrigin).origin));
}

if (require.main === module) {
  try { main(); }
  catch {
    console.error('Check PORT, LINKEDIN_MODE, PUBLIC_ORIGIN and TLS settings.');
    process.exitCode = 1;
  }
}
module.exports = { createHandler };
