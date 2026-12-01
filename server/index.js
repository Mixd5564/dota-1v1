import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { GAME_VERSION } from '../src/engine/config.js';
import { createRoomManager } from './roomManager.js';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
};
export function createGameServer(options) {
  const manager = createRoomManager(options);
  const http = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname === '/health') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ ok: true, version: GAME_VERSION }));
        return;
      }
      let file = path.resolve(dist, '.' + decodeURIComponent(url.pathname));
      if (path.relative(dist, file).startsWith('..') || path.isAbsolute(path.relative(dist, file))) {
        res.writeHead(403).end();
        return;
      }
      if (!(await stat(file).catch(() => null))?.isFile()) file = path.join(dist, 'index.html');
      res.setHeader('content-type', mime[path.extname(file)] ?? 'application/octet-stream');
      createReadStream(file)
        .on('error', () => res.writeHead(404).end())
        .pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  });
  const ws = new WebSocketServer({ server: http, path: '/ws', maxPayload: 2048 });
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
  ws.on('connection', (socket) => {
    socket.alive = true;
    socket.on('pong', () => {
      socket.alive = true;
    });
    let since = Date.now(),
      count = 0;
    socket.on('error', () => socket.terminate());
    socket.on('message', (raw) => {
      if (Date.now() - since >= 1000) {
        since = Date.now();
        count = 0;
      }
      if (++count > 90) return;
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
