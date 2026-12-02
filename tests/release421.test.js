import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { GAME_VERSION } from '../src/engine/config.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));

test('4.2.1 remains a patch in the changelog and current version metadata agrees', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '4.2.1').type, 'patch');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(JSON.parse(read('package.json')).version, GAME_VERSION);
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, GAME_VERSION);
  assert.equal(lock.packages[''].version, GAME_VERSION);
});

test('SHA-256 of all 49 protected files matches the release baseline', () => {
  const manifest = read('tests/protected-assets.sha256').toString().trim().split(/\r?\n/);
  manifest.push(
    'a8bd7df2c6b3abda2fe6b5cf61d12545b14e2bd62d2442fefa960e4dd08a19e7  public/assets/icons/aghanims_shard.png',
    'a2e37040d90d987932686105567dd963f18caedd498f03ae26f0f10f9e20634f  public/assets/icons/ultimate_scepter.png',
  );
  const entries = manifest.map((row) => row.split('  '));
  const icons = readdirSync(new URL('public/assets/icons/', root))
    .filter((name) => /\.(png|svg)$/.test(name))
    .map((name) => `public/assets/icons/${name}`).filter((path) => entries.some(([, file]) => file === path));
  assert.equal(icons.length, 48);
  assert.deepEqual(entries.map(([, path]) => path).sort(), [...icons, 'src/ui/labels.js'].sort());
  for (const [hash, path] of entries) {
    assert.equal(createHash('sha256').update(read(path)).digest('hex'), hash, path);
  }
});

test('engine sources use no browser, rendering or network APIs', () => {
  const forbidden = /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|http)\b/;
  const sources = readdirSync(new URL('src/engine/', root), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile());
  assert.ok(sources.length > 0);
  for (const { parentPath, name } of sources) {
    assert.doesNotMatch(readFileSync(join(parentPath, name), 'utf8'), forbidden, name);
  }
});
