import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeGraphics, renderPixelRatio } from '../src/settings/graphicsPresets.js';
import { createSettingsStore, SETTINGS_KEY } from '../src/settings/settingsStore.js';

test('graphics presets and invalid saved fields normalize to supported values', () => {
  assert.deepEqual(normalizeGraphics({ preset: 'low' }), {
    preset: 'low', shadows: 0, renderScale: 'native1', particleDensity: 40, environmentDetail: 'minimal',
  });
  assert.deepEqual(normalizeGraphics({ preset: 'medium' }), {
    preset: 'medium', shadows: 512, renderScale: 'cap150', particleDensity: 70, environmentDetail: 'full',
  });
  assert.deepEqual(normalizeGraphics({ preset: 'high', shadows: 0 }), {
    preset: 'high', shadows: 2048, renderScale: 'max', particleDensity: 150, environmentDetail: 'full',
  });
  assert.deepEqual(normalizeGraphics({ preset: 'broken' }), normalizeGraphics());
  assert.deepEqual(normalizeGraphics({ preset: { toString: null } }), normalizeGraphics());
  assert.deepEqual(normalizeGraphics({ preset: 'custom', shadows: -1, renderScale: '500',
    particleDensity: 150, environmentDetail: { all: true } }),
  { ...normalizeGraphics({ preset: 'medium' }), preset: 'custom', particleDensity: 150 });
  assert.equal(renderPixelRatio('75', 2), .75);
  assert.equal(renderPixelRatio('100', 2), 1);
  assert.equal(renderPixelRatio('max', 3), 2);
});

test('manual graphics edits apply immediately, persist and switch to custom', () => {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  const store = createSettingsStore(storage);
  const updates = [];
  store.subscribe(({ graphics }) => updates.push(graphics));
  store.setGraphics('preset', 'high');
  store.setGraphics('shadows', 0);
  store.setGraphics('particleDensity', -1);
  assert.deepEqual(updates.map(({ preset }) => preset), ['high', 'custom']);
  assert.equal(updates[1].shadows, 0);
  assert.equal(updates[1].renderScale, 'max');
  assert.deepEqual(createSettingsStore(storage).getSettings().graphics, updates[1]);
  store.setGraphics('preset', 'low');
  store.resetBinds();
  assert.equal(JSON.parse(data.get(SETTINGS_KEY)).graphics.preset, 'low');
});
