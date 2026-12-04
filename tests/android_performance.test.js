import assert from 'node:assert/strict';
import test from 'node:test';
import { createFramePacer, resolveFrameLimit } from '../src/platform/framePacer.js';
import { createLoadingScreen, LOADING_FADE_MS } from '../src/ui/loadingScreen.js';

test('Android defaults to 60 FPS and the pacer preserves phase at 90 and 120 Hz', () => {
  assert.equal(resolveFrameLimit('auto', 'android'), 60);
  assert.equal(resolveFrameLimit('auto', 'web'), 0);
  assert.equal(resolveFrameLimit('unlimited', 'android'), 0);
  for (const refreshRate of [60, 90, 120, 144]) {
    const pacer = createFramePacer();
    let rendered = 0;
    for (let frame = 0; frame < refreshRate; frame++) {
      if (pacer.shouldDraw(frame * 1000 / refreshRate, 60)) rendered++;
    }
    assert.equal(rendered, 60, `${refreshRate} Hz`);
    assert.equal(pacer.shouldDraw(9000, 60), true);
    assert.equal(pacer.shouldDraw(9001, 60), false);
    assert.ok(pacer.remaining(9001) > 0);
    pacer.reset();
    assert.equal(pacer.remaining(9002), null);
    assert.equal(pacer.shouldDraw(9002, 60), true);
    assert.equal(pacer.shouldDraw(9003, 0), true);
  }
});

test('boot and match reuse the loader and progress restarts after dismissal', () => {
  const fill = { style: {} }, status = {};
  const progress = { querySelector: () => fill, setAttribute(name, value) { this[name] = value; } };
  const faded = new Set();
  const screen = {
    hidden: true, dataset: {},
    classList: { remove: (name) => faded.delete(name), add: (name) => faded.add(name) },
    querySelector: (selector) => selector === '.loading-track' ? progress : status,
  };
  const loader = createLoadingScreen({ insertAdjacentHTML() {}, querySelector: () => screen });
  assert.equal(LOADING_FADE_MS, 275);
  loader.show('boot');
  assert.equal(screen.dataset.loading, 'boot');
  assert.equal(screen.hidden, false);
  assert.equal(progress['aria-valuenow'], 10);
  loader.stage(3);
  assert.equal(status.textContent, 'Готово');
  loader.fade();
  assert.equal(faded.has('fade-out'), true);
  loader.hide();
  assert.equal(screen.hidden, true);
  loader.show('match');
  assert.equal(faded.has('fade-out'), false);
  loader.stage(2);
  loader.stage(1);
  assert.equal(progress['aria-valuenow'], 70);
  assert.equal(fill.style.transform, 'scaleX(0.7)');
  assert.equal(status.textContent, 'Компиляция шейдеров…');
});
