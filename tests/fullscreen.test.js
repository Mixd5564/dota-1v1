import assert from 'node:assert/strict';
import test from 'node:test';
import { bindFullscreenKeyboard } from '../src/ui/fullscreen.js';
import { createMatchLeaveGuard } from '../src/ui/matchLeaveGuard.js';

test('fullscreen locks the gameplay keys and leaving unlocks them', async () => {
  const calls = [];
  const doc = new EventTarget();
  doc.defaultView = { navigator: { keyboard: {
    async lock(keys) { calls.push(keys); },
    unlock() { calls.push('unlock'); },
  } } };
  bindFullscreenKeyboard(doc);
  assert.deepEqual(calls, []);
  doc.fullscreenElement = {};
  doc.dispatchEvent(new Event('fullscreenchange'));
  doc.dispatchEvent(new Event('webkitfullscreenchange'));
  assert.deepEqual(calls, [['KeyQ', 'KeyW', 'KeyE', 'KeyD', 'KeyR', 'KeyF', 'Tab']]);
  await Promise.resolve();
  doc.fullscreenElement = null;
  doc.dispatchEvent(new Event('fullscreenchange'));
  assert.equal(calls.at(-1), 'unlock');
});

test('missing support and rejected keyboard lock leave fullscreen usable', async () => {
  const doc = new EventTarget();
  doc.fullscreenElement = {};
  assert.doesNotThrow(() => bindFullscreenKeyboard(doc));
  doc.defaultView = { navigator: { keyboard: { lock: () => Promise.reject(new Error('Permission denied')) } } };
  bindFullscreenKeyboard(doc);
  await new Promise(setImmediate);
});

test('an active match installs one cancellable beforeunload handler and removes it on exit', () => {
  const handlers = new Set();
  const calls = [];
  const setActive = createMatchLeaveGuard({
    addEventListener(type, handler) { calls.push(type); handlers.add(handler); },
    removeEventListener(type, handler) { calls.push(type); handlers.delete(handler); },
  });
  setActive(false);
  assert.equal(handlers.size, 0);
  setActive(true);
  setActive(true);
  assert.equal(handlers.size, 1);
  const event = { preventDefault() { this.defaultPrevented = true; }, returnValue: null };
  [...handlers][0](event);
  assert.equal(event.defaultPrevented, true);
  assert.equal(event.returnValue, '');
  setActive(false);
  assert.equal(handlers.size, 0);
  assert.deepEqual(calls, ['beforeunload', 'beforeunload']);
});
