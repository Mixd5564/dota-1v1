import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import WebSocket from 'ws';
import packageInfo from '../package.json' with { type: 'json' };
import { createGameServer } from '../server/index.js';
import { detectClientPlatform } from '../src/net/clientInfo.js';
import { compareVersions, RELEASES_PATH, RELEASES_URL } from '../src/net/onlineVersion.js';
import { resolveServerConfig, PAGES_URL, RENDER_URL } from '../src/net/serverConfig.js';

test('SemVer compares numeric versions, prereleases and build metadata', () => {
  const chain = [
    '4.9.9', '5.0.0-alpha', '5.0.0-alpha.1', '5.0.0-alpha.beta', '5.0.0-beta',
    '5.0.0-beta.2', '5.0.0-beta.11', '5.0.0-rc.1', '5.0.0', '5.0.0+build',
    '5.9.0', '5.10.0', '9007199254740992.0.0', '9007199254740993.0.0',
  ];
  for (let i = 1; i < chain.length; i++) {
    const expected = chain[i].includes('+') ? 0 : -1;
    assert.equal(compareVersions(chain[i - 1], chain[i]), expected);
    assert.equal(compareVersions(chain[i], chain[i - 1]), expected === 0 ? 0 : 1);
  }
  for (const invalid of [null, '', '5.0', '05.0.0', 'v5.0.0', '5.0.0-01', '5.0.0-rc.', '5.0.0\n']) {
    assert.equal(compareVersions(invalid, '5.0.0'), null);
  }
});

test('backend URL and platform for web, Android and Windows shells', () => {
  for (const [url, runtime, platform, expected] of [
    [PAGES_URL, {}, 'web', RENDER_URL],
    ['https://preview.dota-1v1.pages.dev', {}, 'web', RENDER_URL],
    ['https://other.pages.dev', {}, 'web', RENDER_URL],
    ['capacitor://localhost', {}, 'android', RENDER_URL],
    ['https://localhost', { Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true } }, 'android', RENDER_URL],
    ['http://localhost', { Capacitor: { isNativePlatform: () => true } }, 'android', RENDER_URL],
    ['tauri://localhost', {}, 'desktop', RENDER_URL],
    ['http://tauri.localhost', {}, 'desktop', RENDER_URL],
    ['file:///app/index.html', {}, 'desktop', RENDER_URL],
    ['http://localhost:5173', { navigator: { userAgent: 'Chromium Electron/38.0.0' } }, 'desktop', RENDER_URL],
    ['http://localhost:5173', {}, 'web', 'http://localhost:5173'],
    ['http://127.0.0.1:4180', {}, 'web', 'http://127.0.0.1:4180'],
    [RENDER_URL, {}, 'web', RENDER_URL],
  ]) {
    const location = new URL(url);
    assert.equal(detectClientPlatform({ location, ...runtime }), platform, url);
    assert.deepEqual(resolveServerConfig({ location, platform }), {
      httpUrl: expected, wsUrl: expected.replace(/^http/, 'ws'),
    });
  }
  const location = new URL(PAGES_URL);
  assert.deepEqual(resolveServerConfig({ location, platform: 'android', serverUrl: ' http://localhost:3000/// ' }), {
    httpUrl: 'http://localhost:3000', wsUrl: 'ws://localhost:3000',
  });
  assert.deepEqual(resolveServerConfig({ location, serverUrl: 'https://backend.example/' }), {
    httpUrl: 'https://backend.example', wsUrl: 'wss://backend.example',
  });
});

async function startServer(t, options) {
  const server = createGameServer(options);
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.http.address().port;
}

test('HTTP CORS reflects allowed origins and reuses the release result across callers', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const tag = 'android-v1.0.2';
  const apkUrl = RELEASES_PATH + 'download/' + tag + '/dota-1v1-1.0.2.apk';
  const exeUrl = RELEASES_PATH + 'download/' + tag + '/game.exe';
  const notesUrl = RELEASES_PATH + 'tag/' + tag;
  let releaseRequests = 0;
  const origin = await startServer(t, {
    async fetchRelease(url, options) {
      releaseRequests++;
      assert.equal(url, 'https://api.github.com/repos/Mixd5564/dota-1v1/releases/latest');
      assert.ok(options.signal instanceof AbortSignal);
      return Response.json({
        tag_name: tag, html_url: notesUrl,
        assets: [
          { name: 'fake.apk', browser_download_url: 'https://example.com/fake.apk' },
          { name: 'dota-1v1-0.9.0.apk', browser_download_url: RELEASES_PATH + 'download/' + tag + '/dota-1v1-0.9.0.apk' },
          { name: 'dota-1v1-1.0.2.apk', browser_download_url: apkUrl },
          { name: 'game.exe', browser_download_url: exeUrl },
        ],
      });
    },
  });
  const allowed = [PAGES_URL, 'https://feature.dota-1v1.pages.dev', RENDER_URL, 'http://localhost:5173',
    'http://127.0.0.1:5173', 'https://localhost', 'capacitor://localhost', 'tauri://localhost', 'http://tauri.localhost'];
  await Promise.all(allowed.map(async (source) => {
    const res = await fetch(origin + '/health', { headers: { Origin: source } });
    assert.equal(res.headers.get('access-control-allow-origin'), source);
    assert.equal(res.headers.get('vary'), 'Origin');
    assert.deepEqual(await res.json(), {
      ok: true, version: packageInfo.version, minOnlineVersion: packageInfo.version, releasesUrl: RELEASES_URL,
      androidVersion: '1.0.2', minAndroidVersion: '1.0.2',
      downloads: { latestTag: tag, apkUrl, exeUrl, notesUrl },
    });
  }));
  assert.equal(releaseRequests, 1);
  const anonymous = await fetch(origin + '/health', { method: 'HEAD' });
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.headers.get('access-control-allow-origin'), null);
  const preflight = await fetch(origin + '/api/rooms', {
    method: 'OPTIONS', headers: { Origin: PAGES_URL, 'Access-Control-Request-Method': 'GET' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), PAGES_URL);
  assert.match(preflight.headers.get('access-control-allow-methods'), /\bGET\b/);
  const missing = await fetch(origin + '/api/missing', { headers: { Origin: PAGES_URL } });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('access-control-allow-origin'), PAGES_URL);
  for (const source of ['https://another.pages.dev', PAGES_URL + '.example.com', 'https://example.com', 'null']) {
    const denied = await fetch(origin + '/health', { headers: { Origin: source } });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get('access-control-allow-origin'), null);
  }
  t.mock.timers.tick(599999);
  await (await fetch(origin + '/health')).json();
  assert.equal(releaseRequests, 1);
  t.mock.timers.tick(1);
  await (await fetch(origin + '/health')).json();
  assert.equal(releaseRequests, 2);
});

test('WebSocket denies foreign origins and rejects outdated native clients before room creation', async (t) => {
  const origin = await startServer(t, {
    minOnlineVersion: '5.0.0-rc.2',
    fetchRelease: async () => new Response(null, { status: 429 }),
  });
  const health = await (await fetch(origin + '/health')).json();
  assert.equal(health.minOnlineVersion, '5.0.0-rc.2');
  assert.deepEqual(health.downloads, { latestTag: null, apkUrl: null, exeUrl: null, notesUrl: RELEASES_URL });
  const ws = origin.replace('http:', 'ws:') + '/ws';
  const rejected = new WebSocket(ws, { origin: 'https://dota-1v1.pages.dev.example.org' });
  assert.match((await once(rejected, 'error'))[0].message, /403/);

  for (const [platform, source, version] of [
    ['android', 'capacitor://localhost', '1.0.1'],
    ['desktop', 'http://tauri.localhost', '5.0.0-rc.1'],
    ['android', 'https://localhost', ''],
  ]) {
    const socket = new WebSocket(ws + '?platform=' + platform + '&clientVersion=' + version, { origin: source });
    const closed = once(socket, 'close');
    socket.once('open', () => socket.send(JSON.stringify({ type: 'create', name: 'Old' })));
    const [data] = await once(socket, 'message');
    assert.deepEqual(JSON.parse(data), {
      type: 'error', code: 'UPDATE_REQUIRED',
      latestVersion: platform === 'android' ? health.androidVersion : health.version,
      minOnlineVersion: platform === 'android' ? health.minAndroidVersion : health.minOnlineVersion,
      releasesUrl: RELEASES_URL, apkUrl: null, exeUrl: null,
    });
    const [code, reason] = await closed;
    assert.equal(code, 4002);
    assert.equal(String(reason), 'UPDATE_REQUIRED');
  }
  for (const [query, source] of [
    ['?platform=android&clientVersion=1.0.2', 'https://localhost'],
    ['?platform=desktop&clientVersion=5.0.0-rc.2', 'tauri://localhost'],
    ['?platform=web&clientVersion=0.1.0', PAGES_URL],
    ['', undefined],
    ['', 'https://preview.dota-1v1.pages.dev'],
  ]) {
    const socket = new WebSocket(ws + query, { origin: source });
    socket.once('open', () => socket.send(JSON.stringify({ type: 'create', name: 'Current' })));
    const [data] = await once(socket, 'message');
    assert.equal(JSON.parse(data).type, 'room');
    socket.close();
  }
});

test('MIN_ANDROID_VERSION overrides only the Android minimum', async (t) => {
  const previous = process.env.MIN_ANDROID_VERSION;
  process.env.MIN_ANDROID_VERSION = '1.0.1-rc.2';
  let origin;
  try {
    origin = await startServer(t, { minOnlineVersion: '5.0.0', fetchRelease: async () => new Response(null, { status: 404 }) });
  } finally {
    if (previous === undefined) delete process.env.MIN_ANDROID_VERSION;
    else process.env.MIN_ANDROID_VERSION = previous;
  }
  const health = await (await fetch(origin + '/health')).json();
  assert.equal(health.androidVersion, '1.0.2');
  assert.equal(health.minAndroidVersion, '1.0.1-rc.2');
  assert.equal(health.minOnlineVersion, '5.0.0');
});
