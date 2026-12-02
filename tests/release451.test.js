import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { BOT_THINK_INTERVALS, GAME_VERSION } from '../src/engine/config.js';
import { BOT_DIFFICULTY_META } from '../src/ui/botDifficultyMeta.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const bytes = (file) => readFileSync(new URL('../' + file, import.meta.url));
const read = (file) => bytes(file).toString('utf8');

test('every implemented difficulty has its own Russian label and description', () => {
  assert.deepEqual(Object.keys(BOT_DIFFICULTY_META), Object.keys(BOT_THINK_INTERVALS));
  const entries = Object.values(BOT_DIFFICULTY_META);
  assert.equal(entries.length, 4);
  for (const { label, description } of entries) {
    assert.match(label, /[А-Яа-яЁё]/);
    assert.match(description, /[А-Яа-яЁё]/);
    assert.equal(description, description.trim());
    assert.doesNotMatch(description, /\bCyclone\b/i);
  }
  assert.match(BOT_DIFFICULTY_META.hard.description, /сочетает Eul(?:'s Scepter)? с Requiem/);
  assert.match(BOT_DIFFICULTY_META.unfair.description, /Blink → Eul → Requiem/);
  assert.equal(new Set(entries.map(({ description }) => description)).size, entries.length);
});

test('4.5.1 metadata, 63 protected hashes and engine isolation', () => {
  const pkg = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual([GAME_VERSION, pkg.version, lock.version, lock.packages[''].version, CHANGELOG[0].version],
    Array(5).fill(GAME_VERSION));
  assert.equal(CHANGELOG.find(({ version }) => version === '4.5.1')?.type, 'patch');
  assert.equal(pkg.author, 'Mixd');
  assert.match(read('index.html'), /<meta name="author" content="Mixd">/);
  assert.doesNotMatch(read('index.html').split('<body>')[1], /Mixd/i);
  const files = (dir) => readdirSync(new URL('../' + dir, import.meta.url), { recursive: true });
  for (const file of files('src/ui/').filter((file) => file.endsWith('.js'))) assert.doesNotMatch(read('src/ui/' + file), /Mixd/i);
  const digest = new Map(read('tests/release430-protected.sha256').trim().split(/\r?\n/).map((line) => line.split('  ').reverse()));
  const icons = files('public/assets/icons/').map((file) => 'public/assets/icons/' + file);
  assert.equal(digest.size, 63);
  assert.deepEqual([...icons.filter((file) => digest.has(file)), 'src/ui/labels.js'].sort(), [...digest.keys()].sort());
  for (const [file, hash] of digest) assert.equal(createHash('sha256').update(bytes(file)).digest('hex'), hash, file);
  for (const file of files('src/engine/').filter((file) => file.endsWith('.js'))) {
    assert.doesNotMatch(read('src/engine/' + file), /\b(?:window|document|localStorage|canvas|ctx|AudioContext|Audio|WebSocket|three|ws|https?)\b/, file);
  }
});
