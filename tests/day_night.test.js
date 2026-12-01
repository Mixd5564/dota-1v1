import assert from 'node:assert/strict';
import test from 'node:test';
import { TOWER, UNIT_VISION, WARD_VISION } from '../src/engine/config.js';
import { createDayNight, updateDayNight } from '../src/engine/dayNight.js';
import { createEngine } from '../src/engine/engine.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { getInspectableUnit, getVisionRadius, isPointVisible } from '../src/engine/vision.js';

test('day and night alternate every 300 seconds with a six-second light transition', () => {
  const clock = createDayNight();
  for (const [time, phase, until, factor] of [
    [0, 'day', 300, 0], [299, 'day', 1, 0], [300, 'night', 300, 0],
    [303, 'night', 297, .5], [306, 'night', 294, 1], [600, 'day', 300, 1],
    [603, 'day', 297, .5], [606, 'day', 294, 0],
  ]) {
    updateDayNight(clock, time);
    assert.deepEqual([clock.phase, clock.timeUntilSwitch, clock.nightFactor], [phase, until, factor]);
    assert.equal(clock.cycleProgress, (time % 600) / 600);
  }
});

test('night contracts hero and T1 fog sources while wards retain their range', () => {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false });
  const { state, state: { hero } } = game;
  const tower = state.entities.radiantT1;
  assert.equal(getVisionRadius('hero'), UNIT_VISION.hero);
  assert.equal(getVisionRadius('hero', 'night'), UNIT_VISION.hero * 800 / 1800);
  assert.equal(getVisionRadius('tower'), UNIT_VISION.tower);
  assert.equal(getVisionRadius('tower', 'night'), TOWER.attackRange);
  Object.assign(hero, laneToWorld(-300));
  state.trees = [];
  const heroEdge = laneToWorld(-300, 370);
  state.units = [hero];
  assert.ok(isPointVisible(state, hero.team, heroEdge.x, heroEdge.y));
  assert.equal(game.sandboxToggleDayNight(), 'night');
  assert.equal(isPointVisible(state, hero.team, heroEdge.x, heroEdge.y), false);
  state.units = [tower];
  const towerEdge = laneToWorld(-600, 475);
  assert.equal(isPointVisible(state, hero.team, towerEdge.x, towerEdge.y), false);
  game.sandboxToggleDayNight();
  assert.ok(isPointVisible(state, hero.team, towerEdge.x, towerEdge.y));
  state.units = [];
  state.wards = [{ ...laneToWorld(-300), team: hero.team, expiresAt: 180 }];
  const wardEdge = laneToWorld(-300, WARD_VISION - 1);
  assert.ok(isPointVisible(state, hero.team, wardEdge.x, wardEdge.y));
  game.sandboxToggleDayNight();
  assert.ok(isPointVisible(state, hero.team, wardEdge.x, wardEdge.y));
});

test('the sandbox clock can switch instantly, pauses, and resets at a new match', () => {
  const game = createEngine({ mode: 'sandbox', botEnabled: false });
  const { state } = game;
  state.nextWaveAt = Infinity;
  state.matchTime = 299.5;
  game.setPaused(true);
  assert.equal(game.sandboxToggleDayNight(), false);
  game.update(5);
  assert.equal(state.matchTime, 299.5);
  game.setPaused(false);
  game.update(.5);
  assert.equal(state.dayNight.phase, 'night');
  assert.equal(game.sandboxToggleDayNight(), 'day');
  assert.equal(state.dayNight.nightFactor, 0);
  assert.equal(game.sandboxToggleDayNight(), 'night');
  assert.equal(state.dayNight.nightFactor, 1);
  assert.equal(state.dayNight.timeUntilSwitch, 300);
  game.startNewMatch({ mode: 'duel' });
  assert.equal(game.sandboxToggleDayNight(), false);
  assert.deepEqual(state.dayNight, createDayNight(-90));
});

test('inspection resolves live visible units and rejects the local hero, fog and deaths', () => {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false });
  const state = game.state;
  const { hero, entities: { direHero, radiantT1 } } = state;
  state.units = [hero, direHero];
  state.trees = [];
  Object.assign(hero, laneToWorld(-330));
  Object.assign(direHero, laneToWorld(-330, 400));
  assert.equal(getInspectableUnit(state, direHero.id), direHero);
  assert.equal(getInspectableUnit(state, radiantT1.id), radiantT1);
  assert.equal(getInspectableUnit(state, hero.id), null);
  game.sandboxToggleDayNight();
  assert.equal(getInspectableUnit(state, direHero.id), null);
  Object.assign(direHero, laneToWorld(-330, 120));
  assert.equal(getInspectableUnit(state, direHero.id), direHero);
  direHero.alive = false;
  assert.equal(getInspectableUnit(state, direHero.id), null);
});
