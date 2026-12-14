import assert from 'node:assert/strict';
import test from 'node:test';
import { GAME_VERSION } from '../src/engine/config.js';
import { CHANGELOG, RELEASE_DETAILS, hasReleaseDetails } from '../src/ui/changelogData.js';
import { createChangelog } from '../src/ui/changelog.js';

test('the changelog is complete and unique since 4.0.0', () => {
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.deepEqual(CHANGELOG.map(({ version }) => version),
    ['5.1.1', '5.1.0', '5.0.0', '4.5.0', '4.4.0', '4.3.0', '4.2.0', '4.1.0', '4.0.0']);
  const versions = new Set();
  for (const { version, title, type, items } of CHANGELOG) {
    assert.match(version, /^[4-9]\.\d+\.\d+$/);
    assert.ok(!versions.has(version));
    versions.add(version);
    assert.ok(title.trim());
    if (version.endsWith('.0')) assert.ok(['major', 'minor'].includes(type));
    else assert.equal(type, 'patch');
    assert.ok(Array.isArray(items) && items.length >= 2 && items.length <= 4);
    assert.ok(items.every((item) => typeof item === 'string' && item.trim()));
  }
  const numericOrder = new Intl.Collator('en', { numeric: true });
  assert.deepEqual([...versions], [...versions].sort((a, b) => numericOrder.compare(b, a)));
});

test('release details define unique nonempty categories for exactly the supported releases', () => {
  const versions = CHANGELOG.map(({ version }) => version)
    .filter((version) => Number(version.split('.')[0]) >= 4 && version.endsWith('.0'));
  assert.deepEqual(Object.keys(RELEASE_DETAILS), versions);
  for (const version of versions) {
    assert.ok(hasReleaseDetails(version));
    const { categories } = RELEASE_DETAILS[version];
    assert.ok(categories.length > 0);
    assert.equal(new Set(categories.map(({ title }) => title)).size, categories.length);
    for (const { title, items } of categories) {
      assert.ok(title.trim() && items.length > 0 && items.every((item) => item.trim()));
      assert.doesNotMatch(items.join(' '), /SHA-256|CSS|рефакторинг|тестами/i);
    }
  }
  for (const version of ['4.5.1', '4.5.2', '3.6.0', '6.0.0']) assert.equal(hasReleaseDetails(version), false);
});

test('details render categories in their own dialog and restore focus and list scroll', () => {
  class Element extends EventTarget {
    nodes = {};
    querySelector(selector) { return this.nodes[selector]; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
  }
  const root = new Element(), history = new Element(), details = new Element();
  const list = new Element(), categories = new Element(), title = {}, version = {};
  root.nodes = { '#game-changelog': history, '#release-details': details };
  history.nodes = { '.changelog-list': list, '.changelog-close': new Element() };
  details.nodes = { '.release-category-list': categories, '.release-version': version, h2: title, '.changelog-close': new Element() };
  root.insertAdjacentHTML = (_, html) => {
    assert.match(html, /data-release="5\.0\.0"/);
    assert.doesNotMatch(html, /data-release="(?:4\.5\.1|3\.6\.0)"/);
  };
  const controller = createChangelog(root);
  controller.show();
  list.scrollTop = 90;
  const button = { dataset: { release: '4.5.0' }, focus(options) { this.focusOptions = options; } };
  const click = new Event('click');
  Object.defineProperty(click, 'target', { value: { closest: () => button } });
  list.dispatchEvent(click);
  assert.ok(history.open && details.open);
  assert.equal(version.textContent, 'v4.5.0');
  assert.match(categories.innerHTML, /Герои/);
  assert.equal(categories.scrollTop, 0);
  list.scrollTop = 0;
  details.nodes['.changelog-close'].dispatchEvent(new Event('click'));
  assert.ok(history.open && !details.open);
  assert.equal(list.scrollTop, 90);
  assert.deepEqual(button.focusOptions, { preventScroll: true });
  controller.close();
  assert.equal(history.open, false);
});
