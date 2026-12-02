import assert from 'node:assert/strict';
import test from 'node:test';
import { createFullscreenPrompt, setSkipFullscreenPrompt, skipsFullscreenPrompt, toggleFullscreen } from '../src/ui/fullscreen.js';

function setup() {
  const stored = new Map();
  const doc = { fullscreenElement: null, exitFullscreen() {}, documentElement: { requestFullscreen() {} }, defaultView: { localStorage: {
    getItem: (key) => stored.get(key), setItem: (key, value) => stored.set(key, value), removeItem: (key) => stored.delete(key),
  } } };
  const selectors = new Map();
  const dialog = Object.assign(new EventTarget(), {
    open: false, showModal() { this.open = true; }, close() { this.open = false; },
    querySelector(selector) {
      if (!selectors.has(selector)) selectors.set(selector, new EventTarget());
      return selectors.get(selector);
    },
  });
  const prompt = createFullscreenPrompt({ ownerDocument: doc, insertAdjacentHTML() {}, querySelector: () => dialog });
  return { doc, prompt, dialog };
}

test('window choice starts exactly once and persists only when selected', () => {
  const { doc, prompt, dialog } = setup();
  let starts = 0;
  const start = () => { starts++; };
  prompt.beforeStart(start);
  assert.equal(starts, 0);
  assert.ok(prompt.open);
  dialog.querySelector('.fullscreen-skip').checked = true;
  dialog.querySelector('.fullscreen-window').dispatchEvent(new Event('click'));
  dialog.querySelector('.fullscreen-window').dispatchEvent(new Event('click'));
  assert.equal(starts, 1);
  assert.ok(skipsFullscreenPrompt(doc));
  prompt.beforeStart(start);
  assert.equal(starts, 2);
  assert.equal(prompt.open, false);
  setSkipFullscreenPrompt(doc, false);
  prompt.beforeStart(start);
  assert.ok(prompt.open);
});

test('fullscreen is requested synchronously and a rejected request still starts the match', async () => {
  const { doc, prompt, dialog } = setup();
  const order = [];
  doc.documentElement.requestFullscreen = () => {
    order.push('request');
    return Promise.reject(Error('denied'));
  };
  prompt.beforeStart(() => order.push('start'));
  dialog.querySelector('.fullscreen-enter').dispatchEvent(new Event('click'));
  assert.deepEqual(order, ['request', 'start']);
  doc.fullscreenElement = doc.documentElement;
  doc.exitFullscreen = () => order.push('exit');
  prompt.beforeStart(() => order.push('already-fullscreen'));
  await toggleFullscreen(doc);
  assert.deepEqual(order, ['request', 'start', 'already-fullscreen', 'exit']);
});
