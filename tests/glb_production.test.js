import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'vite';
import { createGameServer } from '../server/index.js';
import { GLB_HERO_CONFIG } from '../src/render3d/glbHeroLoader.js';

const root = new URL('../', import.meta.url);
const paths = ['pudge', 'shadow_fiend'].map((heroId) => GLB_HERO_CONFIG[heroId].path);
const sources = paths.map((path) => 'public' + path);
const gitOptions = { cwd: root, encoding: 'utf8' };
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

test('hero GLBs are tracked at the paths used by the renderer and are never ignored', () => {
  const tracked = execFileSync('git', ['ls-files', '--', '*.glb'], gitOptions).trim().split(/\r?\n/);
  for (const source of sources) assert.ok(tracked.includes(source), source);
  const ignored = spawnSync('git', ['check-ignore', '-v', '--no-index', '--', ...sources], gitOptions);
  assert.ifError(ignored.error);
  assert.equal(ignored.status, 1, ignored.stdout || ignored.stderr);
});

test('the production build copies both GLBs and the game server serves their binary contents', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'dota-glb-test-'));
  const distDir = join(temp, 'dist');
  let server;
  t.after(async () => {
    try {
      await server?.close();
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
  await build({ root: fileURLToPath(root), build: { outDir: distDir }, logLevel: 'error' });
  const entries = (await readdir(distDir, { recursive: true })).map((entry) => entry.replaceAll('\\', '/'));
  const headers = await readFile(join(distDir, '_headers'), 'utf8');

  server = createGameServer({ distDir });
  server.http.listen(0, '127.0.0.1');
  await once(server.http, 'listening');
  const origin = `http://127.0.0.1:${server.http.address().port}`;
  for (const path of paths) {
    const relative = path.slice(1);
    assert.ok(entries.includes(relative), relative);
    assert.ok(headers.replaceAll('\r\n', '\n').includes(`${path}\n  Content-Type: model/gltf-binary`), path);
    const source = await readFile(new URL('public' + path, root));
    const built = await readFile(join(distDir, relative));
    assert.equal(sha256(built), sha256(source), relative);
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('content-type'), 'model/gltf-binary', path);
    const body = Buffer.from(await response.arrayBuffer());
    assert.equal(body.toString('ascii', 0, 4), 'glTF', path);
    assert.equal(sha256(body), sha256(source), path);
  }
  const missing = await fetch(origin + '/assets/models/missing.glb');
  assert.equal(missing.status, 404);
  await missing.arrayBuffer();
});
