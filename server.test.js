'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, symlinkSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createHandler } = require('./server.js');

const host = '127.0.0.1:8787';
const origin = 'https://' + host;
const callback = '/auth/linkedin/callback';
const scope = 'r_1st_connections';
const token = { access_token: 'synthetic-token', expires_in: 900, scope };

// In-memory request/response doubles. No socket, certificate or live account required.
function fixture(options = {}) {
  let clock = 1000;
  const base = options.publicOrigin || origin;
  const defaults = options.publicOrigin ? { host: new URL(base).host, 'x-forwarded-proto': 'https' } : { host };
  const expectedScope = options.mode === 'profile' ? 'openid profile' : scope;
  const calls = [], replies = [];
  const handler = createHandler({
    port: 8787, tls: true, clientId: 'test-app', clientSecret: 'synthetic-secret',
    now: () => clock, fetchImpl: async (url, init) => {
      calls.push({ url, init });
      const reply = replies.shift();
      if (!reply || reply instanceof Error) throw reply || new Error('Unexpected request');
      return Response.json(reply.data, { status: reply.status || 200 });
    }, ...options
  });
  async function request(url, cookie = '', headers = {}, method = 'GET') {
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      writeHead(status, values) { this.status = status; Object.assign(this.headers, values); },
      end(value) { this.body = value?.toString() || ''; }
    };
    await handler({ url, method, headers: { ...defaults, cookie, ...headers } }, res);
    assert.equal(res.headers['Access-Control-Allow-Origin'], undefined);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.doesNotMatch(JSON.stringify(res), /synthetic-secret|synthetic-token/);
    res.cookie = res.headers['Set-Cookie']?.split(';')[0];
    return res;
  }
  async function begin() {
    const res = await request('/auth/linkedin');
    const url = new URL(res.headers.Location);
    assert.equal(url.origin + url.pathname, 'https://www.linkedin.com/oauth/v2/authorization');
    assert.equal(url.searchParams.get('scope'), expectedScope);
    assert.equal(url.searchParams.get('redirect_uri'), base + callback);
    assert.equal(url.searchParams.get('response_type'), 'code');
    assert.match(res.headers['Set-Cookie'], /^__Host-signal-8787=.+; Path=\/; HttpOnly; Secure; SameSite=Lax;/);
    const state = url.searchParams.get('state');
    assert.ok(state.length >= 32);
    return { path: callback + '?state=' + state + '&code=test-code', cookie: res.cookie };
  }
  async function connect(profile) {
    const pending = await begin();
    replies.push({ data: { ...token, scope: expectedScope } });
    if (profile) replies.push({ data: profile });
    const res = await request(pending.path, pending.cookie, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' });
    assert.equal(res.headers.Location, '/?linked=1');
    assert.notEqual(res.cookie, pending.cookie);
    return res.cookie;
  }
  return { request, begin, connect, calls, replies, advance: seconds => { clock += seconds * 1000; } };
}

test('credentials cannot enable OAuth on a plain HTTP server', async () => {
  const f = fixture({ tls: false });
  assert.deepEqual(JSON.parse((await f.request('/api/status')).body), {
    configured: false, connected: false, profileName: '', canReadConnections: false
  });
  assert.equal((await f.request('/auth/linkedin')).status, 503);
  assert.equal((await f.request('/api/connections')).status, 401);
  assert.equal(f.calls.length, 0);
});

test('host, origin, fetch metadata, and method checks guard local routes', async () => {
  const { request } = fixture();
  assert.equal((await request('/', '', { host: 'example.invalid:8787' })).status, 403);
  assert.equal((await request('/api/status', '', { origin: 'null' })).status, 403);
  assert.equal((await request('/api/connections', '', { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await request('/auth/linkedin', '', { 'sec-fetch-mode': 'cors' })).status, 403);
  assert.equal((await request('/api/disconnect')).status, 405);
  assert.equal((await request('/api/disconnect', '', {}, 'POST')).status, 403);
  assert.equal((await request('/api/disconnect', '', { origin: 'https://example.invalid' }, 'POST')).status, 403);
});

test('only allowlisted assets are served and symlinks are rejected', async t => {
  const root = mkdtempSync(join(tmpdir(), 'signal-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of ['index.html', 'privacy.html', 'archive.js', 'contacts.js', 'network.js', 'visual.js', 'storage.js', 'sw.js', 'manifest.webmanifest', 'logo.png', 'private.csv']) writeFileSync(join(root, name), name);
  const { request } = fixture({ root });
  assert.equal((await request('/?linked=1', '', { 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site' })).body, 'index.html');
  assert.equal((await request('/archive.js?v=1')).body, 'archive.js');
  assert.equal((await request('/contacts.js')).body, 'contacts.js');
  assert.equal((await request('/network.js')).body, 'network.js');
  assert.equal((await request('/visual.js')).body, 'visual.js');
  assert.equal((await request('/storage.js')).body, 'storage.js');
  assert.equal((await request('/sw.js')).body, 'sw.js');
  assert.equal((await request('/manifest.webmanifest')).headers['Content-Type'], 'application/manifest+json; charset=utf-8');
  assert.equal((await request('/logo.png')).headers['Content-Type'], 'image/png');
  assert.equal((await request('/privacy.html', '', { 'sec-fetch-mode': 'navigate', 'sec-fetch-site': 'cross-site' })).body, 'privacy.html');
  for (const path of ['/private.csv', '/server.js', '/private.csv/../index.html', '/%2e%2e/index.html', '//remote.invalid/', '/.env']) {
    assert.equal((await request(path)).status, 404);
  }
  symlinkSync(join(root, 'private.csv'), join(root, 'demo.js'));
  assert.equal((await request('/demo.js')).status, 404);
});

test('state is time-limited, browser-bound and single-use', async () => {
  const f = fixture();
  const a = await f.begin(), b = await f.begin();
  assert.notEqual(a.path, b.path);
  for (const [url, cookie] of [[a.path, b.cookie], [b.path, ''], [a.path + '&state=bad', a.cookie],
    [a.path + '&error=denied', a.cookie], [a.path, a.cookie]]) {
    assert.equal((await f.request(url, cookie)).headers.Location, '/?linked=0');
  }
  f.advance(601);
  assert.equal((await f.request(b.path, b.cookie)).headers.Location, '/?linked=0');
  assert.equal(f.calls.length, 0);
});

test('token exchange uses a fixed endpoint, rejects replay and never fetches contacts automatically', async () => {
  const f = fixture();
  const a = await f.begin();
  f.replies.push({ data: token });
  const res = await f.request(a.path, a.cookie);
  assert.equal((await f.request(a.path, a.cookie)).headers.Location, '/?linked=0');
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, 'https://www.linkedin.com/oauth/v2/accessToken');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.equal(init.body.get('client_secret'), 'synthetic-secret');
  assert.equal(init.body.get('code'), 'test-code');
  assert.equal(init.body.get('redirect_uri'), origin + callback);
  assert.deepEqual(JSON.parse((await f.request('/api/status', res.cookie)).body), {
    configured: true, connected: true, profileName: '', canReadConnections: true
  });
  assert.equal((await f.request('/api/connections', a.cookie)).status, 401);
});

test('bad grants and token errors redirect without leaking provider details', async () => {
  const f = fixture();
  for (const reply of [new Error('synthetic-secret'), { data: { ...token, scope: 'other' } }, { data: { ...token, expires_in: 0 } }]) {
    const a = await f.begin();
    f.replies.push(reply);
    assert.equal((await f.request(a.path, a.cookie)).headers.Location, '/?linked=0');
  }
});

test('name projection uses the preferred locale, skips hidden members and ignores remote pagination URLs', async () => {
  const f = fixture();
  const cookie = await f.connect();
  const firstName = { localized: { en_US: 'Sample', fr_FR: 'Exemple' }, preferredLocale: { language: 'fr', country: 'FR' } };
  const lastName = { localized: { en_US: 'Test' } };
  f.replies.push(
    { data: { elements: [{ 'to~': { firstName, lastName, id: 'hidden-id' } }], paging: { start: 0, total: 2, links: ['https://example.invalid'] } } },
    { data: { elements: [{ to: 'hidden-member' }], paging: { start: 1, total: 2 } } }
  );
  const res = await f.request('/api/connections', cookie);
  assert.deepEqual(JSON.parse(res.body), { rows: [['Exemple Test', '', '', '', '', 0, []]], total: 2 });
  assert.equal(f.calls.length, 3);
  for (const [start, { url, init }] of f.calls.slice(1).entries()) {
    assert.equal(url, 'https://api.linkedin.com/v2/connections?q=viewer&projection=(elements(*(to~)),paging)&start=' + start + '&count=50');
    assert.equal(init.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(init.redirect, 'error');
  }
});

test('disconnect and expiry immediately disable access', async () => {
  const f = fixture();
  const cookie = await f.connect();
  const res = await f.request('/api/disconnect', cookie, { origin }, 'POST');
  assert.match(res.headers['Set-Cookie'], /Max-Age=0/);
  assert.equal((await f.request('/api/connections', cookie)).status, 401);
  const next = await f.connect();
  f.advance(901);
  assert.equal((await f.request('/api/connections', next)).status, 401);
  assert.equal(f.calls.length, 2);
});

test('failed imports never expose upstream responses or partial results', async () => {
  const f = fixture();
  const cookie = await f.connect();
  for (const status of [403, 429, 500, 401]) {
    f.replies.push({ status, data: { message: 'synthetic-token' } });
    const res = await f.request('/api/connections', cookie);
    assert.equal(res.status, status === 500 ? 502 : status);
    assert.deepEqual(Object.keys(JSON.parse(res.body)), ['error']);
  }
  assert.equal((await f.request('/api/connections', cookie)).status, 401);
});

const proxy = { tls: false, publicOrigin: 'https://signal.example' };

test('rejects noncanonical origins, insecure deployments and invalid modes', () => {
  for (const publicOrigin of ['http://signal.example', 'https://signal.example/', 'https://*.example',
    'https://name@signal.example', 'https://signal.example:443', 'https://signal.example/path',
    'https://signal.example?q=1', 'https://signal.example#ignored', 'not an origin']) {
    assert.throws(() => fixture({ tls: false, publicOrigin }));
  }
  assert.throws(() => fixture({ ...proxy, tls: true }));
  assert.throws(() => fixture({ mode: 'arbitrary' }));
});

test('single-host proxy requires the fixed host and HTTPS and ignores forwarded hosts', async () => {
  const f = fixture(proxy);
  for (const headers of [
    { host, 'x-forwarded-host': 'signal.example' }, { 'x-forwarded-proto': undefined },
    { 'x-forwarded-proto': 'http' }, { 'x-forwarded-proto': 'https, http' }, { origin }
  ]) assert.equal((await f.request('/api/status', '', headers)).status, 403);
  const res = await f.request('/auth/linkedin?redirect_uri=https://example.invalid', '', {
    'x-forwarded-host': 'example.invalid', forwarded: 'host=example.invalid'
  });
  assert.equal(new URL(res.headers.Location).searchParams.get('redirect_uri'), proxy.publicOrigin + callback);
  const cookie = await f.connect();
  assert.equal(f.calls[0].init.body.get('redirect_uri'), proxy.publicOrigin + callback);
  assert.equal((await f.request('/api/disconnect', cookie, { origin }, 'POST')).status, 403);
  assert.equal((await f.request('/api/disconnect', cookie, { origin: proxy.publicOrigin }, 'POST')).status, 200);
});

test('profile mode keeps only the display name from UserInfo and cannot read connections', async () => {
  const f = fixture({ ...proxy, mode: 'profile' });
  const pending = await f.begin();
  f.replies.push(
    { data: { ...token, scope: 'profile%20openid', id_token: 'unused' } },
    { data: { name: '  Example Member  ', sub: 'ignored', email: 'unused@example.invalid' } }
  );
  const result = await f.request(pending.path, pending.cookie);
  assert.equal(result.headers.Location, '/?linked=1');
  assert.equal(f.calls[1].url, 'https://api.linkedin.com/v2/userinfo');
  assert.equal(f.calls[1].init.redirect, 'error');
  assert.equal(f.calls[1].init.headers.Authorization, 'Bearer synthetic-token');
  assert.deepEqual(JSON.parse((await f.request('/api/status', result.cookie)).body), {
    configured: true, connected: true, profileName: 'Example Member', canReadConnections: false
  });
  const denied = await f.request('/api/connections', result.cookie);
  assert.equal(denied.status, 403);
  assert.match(denied.body, /Profile-only/);
  assert.equal(f.calls.length, 2);
});

test('profile mode isolates browsers, expires names, and disconnects only the active session', async () => {
  const f = fixture({ mode: 'profile' });
  const a = await f.connect({ given_name: 'Example', family_name: 'One' });
  const b = await f.connect({ name: 'Example Two' });
  const name = async cookie => JSON.parse((await f.request('/api/status', cookie)).body).profileName;
  assert.equal(await name(), '');
  assert.equal(await name(a), 'Example One');
  assert.equal(await name(b), 'Example Two');
  await f.request('/api/disconnect', a, { origin }, 'POST');
  assert.equal(await name(a), '');
  assert.equal(await name(b), 'Example Two');
  f.advance(901);
  assert.equal(await name(b), '');
});

test('unexpected scopes, missing names or unavailable UserInfo fail closed', async () => {
  for (const reply of [null, { data: {} }, { status: 403, data: { error: 'synthetic-secret' } }]) {
    const f = fixture({ ...proxy, mode: 'profile' });
    const pending = await f.begin();
    f.replies.push({ data: { ...token, scope: reply ? 'openid profile' : 'openid profile email' } });
    if (reply) f.replies.push(reply);
    const res = await f.request(pending.path, pending.cookie);
    assert.equal(res.headers.Location, '/?linked=0');
    assert.equal(f.calls.length, reply ? 2 : 1);
    assert.equal(JSON.parse((await f.request('/api/status', pending.cookie)).body).connected, false);
  }
});
