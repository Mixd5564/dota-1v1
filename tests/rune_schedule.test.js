import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/engine/gameState.js';
import { getNextRuneInfo, updateRunes } from '../src/engine/runes.js';

test('the next rune follows the water and power spawn schedule', () => {
  assert.deepEqual(getNextRuneInfo(0), { type: 'water', time: 120, remaining: 120 });
  assert.deepEqual(getNextRuneInfo(82), { type: 'water', time: 120, remaining: 38 });
  assert.deepEqual(getNextRuneInfo(120), { type: 'water', time: 240, remaining: 120 });
  assert.deepEqual(getNextRuneInfo(240), { type: 'power', time: 360, remaining: 120 });
  assert.deepEqual(getNextRuneInfo(359.5), { type: 'power', time: 360, remaining: .5 });
  assert.deepEqual(getNextRuneInfo(360), { type: 'power', time: 480, remaining: 120 });

  const state = createGameState();
  for (const time of [0, 120, 240, 360, 480]) {
    state.matchTime = time;
    updateRunes(state, () => 0);
    assert.equal(getNextRuneInfo(time).time, state.nextRuneAt);
    if (time) assert.equal(state.runes[0].type, time < 360 ? 'water' : time === 360 ? 'dd' : 'haste');
  }
});
