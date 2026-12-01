import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_VERSION } from '../src/engine/config.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

test('the changelog is complete, unique and sorted from the current version to launch', () => {
  assert.ok(CHANGELOG.length > 0);
  assert.equal(CHANGELOG[0].version, '3.4.0');
  assert.equal(CHANGELOG[0].type, 'minor');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(CHANGELOG.at(-1).version, '1.0.0');
  const versions = new Set();
  for (const { version, title, type, items } of CHANGELOG) {
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.ok(!versions.has(version));
    versions.add(version);
    assert.ok(title.trim());
    assert.ok(['major', 'minor', 'patch'].includes(type));
    assert.ok(Array.isArray(items) && items.length >= 2 && items.length <= 4);
    assert.ok(items.every((item) => typeof item === 'string' && item.trim()));
  }
  const numericOrder = new Intl.Collator('en', { numeric: true });
  assert.deepEqual([...versions], [...versions].sort((a, b) => numericOrder.compare(b, a)));
});
