import assert from 'node:assert/strict';
import test from 'node:test';
import { createFramePacer, resolveFrameLimit } from '../src/platform/framePacer.js';
import { createLoadingScreen, LOADING_FADE_MS, MOBILE_LOAD_MIN_MS, revealLoadedMatch } from '../src/ui/loadingScreen.js';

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
  const fill = { style: {} }, status = {}, percent = {}, cards = {}, mode = {};
  const progress = { querySelector: () => fill, setAttribute(name, value) { this[name] = value; } };
  const faded = new Set();
  const screen = {
    hidden: true, dataset: {},
    classList: { remove: (name) => faded.delete(name), add: (name) => faded.add(name) },
    querySelector: (selector) => ({
      '.loading-track': progress, '[role="status"]': status, '.loading-percent': percent,
      '.loading-matchup': cards, '.loading-mode': mode,
    })[selector],
  };
  const loader = createLoadingScreen({ insertAdjacentHTML() {}, querySelector: () => screen });
  assert.equal(LOADING_FADE_MS, 350);
  loader.show('boot');
  assert.equal(screen.dataset.loading, 'boot');
  assert.equal(screen.hidden, false);
  assert.equal(progress['aria-valuenow'], 8);
  loader.stage(5);
  assert.equal(status.textContent, 'Готово');
  assert.equal(percent.textContent, '100%');
  loader.fade();
  assert.equal(faded.has('fade-out'), true);
  loader.hide();
  assert.equal(screen.hidden, true);
  loader.show('match', { radiantHeroId: 'shadow_fiend', direHeroId: 'pudge', mode: 'sandbox' });
  assert.match(cards.innerHTML, /Shadow Fiend.*VS.*Pudge/);
  assert.equal(mode.textContent, 'Песочница');
  assert.equal(faded.has('fade-out'), false);
  loader.stage(3);
  loader.stage(1);
  assert.equal(progress['aria-valuenow'], 68);
  assert.equal(fill.style.transform, 'scaleX(0.68)');
  assert.equal(status.textContent, 'Компиляция шейдеров…');
});

test('mobile offline play stays blocked through the minimum display time and fade', async () => {
  const steps = [];
  const load = revealLoadedMatch({
    mobile: true, shownAt: 100, now: () => 600, signal: new AbortController().signal,
    delay: (ms) => new Promise((resolve) => steps.push([ms, resolve])),
    fade: () => steps.push('fade'), enter: () => steps.push('enter'), hide: () => steps.push('hide'),
  });
  assert.equal(steps[0][0], MOBILE_LOAD_MIN_MS - 500);
  steps[0][1]();
  await Promise.resolve();
  assert.deepEqual(steps.slice(1).map((step) => Array.isArray(step) ? step[0] : step), ['fade', LOADING_FADE_MS]);
  steps[2][1]();
  assert.equal(await load, true);
  assert.deepEqual(steps.slice(3), ['hide', 'enter']);
});

test('online play waits for server readiness and canceled loads never enter', async () => {
  const steps = [];
  const controller = new AbortController();
  let live;
  const game = { markLoaded: () => steps.push('ready'), whenLive: new Promise((resolve) => { live = resolve; }) };
  const options = {
    game, signal: controller.signal, delay: async (ms) => steps.push(ms),
    fade: () => steps.push('fade'), enter: () => steps.push('enter'), hide: () => steps.push('hide'),
  };
  const load = revealLoadedMatch(options);
  assert.deepEqual(steps, ['ready']);
  live(true);
  assert.equal(await load, true);
  assert.deepEqual(steps, ['ready', 'enter', 'fade', 180, 'hide']);
  controller.abort();
  assert.equal(await revealLoadedMatch(options), false);
  assert.deepEqual(steps.slice(-2), ['hide', 'ready']);
});
