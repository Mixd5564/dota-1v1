import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import packageInfo from '../package.json' with { type: 'json' };
import { compareVersions, needsOnlineUpdate, onlineVersionInfo, RELEASES_URL, UPDATE_REQUIRED, UPDATE_REQUIRED_CLOSE } from '../src/net/onlineVersion.js';
import { cacheReleaseDownloads } from './releaseDownloads.js';
import { createRoomManager } from './roomManager.js';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.wav': 'audio/wav',
};
const allowedOrigins = new Set([
  'https://dota-1v1.pages.dev', 'https://dota-1v1.onrender.com', 'https://localhost', 'capacitor://localhost',
  'tauri://localhost', 'http://tauri.localhost',
]);
function isAllowedOrigin(origin) {
  return origin === undefined || allowedOrigins.has(origin)
    || /^https:\/\/(?:[a-z0-9-]+\.)+dota-1v1\.pages\.dev$/.test(origin)
    || /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(origin);
}

function versionMinimum(minimum, fallback) {
  return compareVersions(minimum, fallback) === null ? fallback : minimum;
}

export function createGameServer({
  minOnlineVersion, minAndroidVersion, fetchRelease = fetch, distDir = dist, ...options
} = {}) {
  const { version, androidVersion } = packageInfo;
  const versions = {
    version,
    minOnlineVersion: versionMinimum(minOnlineVersion ?? process.env.MIN_ONLINE_VERSION, version),
    androidVersion,
    minAndroidVersion: versionMinimum(minAndroidVersion ?? process.env.MIN_ANDROID_VERSION, packageInfo.minAndroidVersion),
  };
  const downloads = cacheReleaseDownloads(fetchRelease);
  const manager = createRoomManager(options);
  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://render.invalid');
      if (url.pathname === '/health' || url.pathname.startsWith('/api/')) {
        const { origin } = req.headers;
        res.setHeader('Vary', 'Origin');
        if (!isAllowedOrigin(origin)) return res.writeHead(403).end();
        if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
        if (req.method === 'OPTIONS') {
          return res.writeHead(204, {
            'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '600',
          }).end();
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      if (url.pathname === '/health') {
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        if (req.method === 'HEAD') return res.end();
        res.end(JSON.stringify({
          ok: true, ...versions, releasesUrl: RELEASES_URL,
          downloads: await downloads(),
        }));
        return;
      }
      const file = path.resolve(distDir, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
      const relative = path.relative(distDir, file);
      if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
        res.writeHead(403).end();
        return;
      }
      if (!(await stat(file).catch(() => null))?.isFile()) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader('content-type', mime[path.extname(file)] ?? 'application/octet-stream');
      if (req.method === 'HEAD') return res.end();
      createReadStream(file)
        .on('error', () => res.headersSent ? res.destroy() : res.writeHead(404).end())
        .pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  });
  const ws = new WebSocketServer({
    server: http, path: '/ws', maxPayload: 2048,
    verifyClient: ({ origin }, done) => done(isAllowedOrigin(origin), 403),
  });
  const heartbeat = setInterval(() => {
    for (const socket of ws.clients) {
      if (!socket.alive) {
        socket.terminate();
        continue;
      }
      socket.alive = false;
      socket.ping();
    }
  }, 15000);
  ws.on('connection', async (socket, req) => {
    socket.alive = true;
    socket.on('error', () => socket.terminate());
    socket.on('pong', () => {
      socket.alive = true;
    });
    const { searchParams } = new URL(req.url, 'http://render.invalid');
    const platform = searchParams.get('platform');
    const required = onlineVersionInfo(platform, versions);
    if (needsOnlineUpdate(platform, searchParams.get('clientVersion'), required.minOnlineVersion)) {
      const { apkUrl, exeUrl } = await downloads();
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({
          type: 'error', code: UPDATE_REQUIRED, ...required, releasesUrl: RELEASES_URL, apkUrl, exeUrl,
        }));
        socket.close(UPDATE_REQUIRED_CLOSE, UPDATE_REQUIRED);
      }
      return;
    }
    let since = Date.now(),
      count = 0;
    socket.on('message', (raw, binary) => {
      if (Date.now() - since >= 1000) {
        since = Date.now();
        count = 0;
      }
      if (++count > 90 || binary) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      manager.handle(socket, msg);
    });
    socket.on('close', () => manager.disconnect(socket));
  });
  return {
    http,
    manager,
    close() {
      clearInterval(heartbeat);
      manager.close();
      for (const s of ws.clients) s.terminate();
      ws.close();
      return new Promise((resolve) => http.close(resolve));
    },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  createGameServer().http.listen(Number(process.env.PORT || 3000));
