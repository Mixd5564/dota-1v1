import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { laneToWorld } from '../src/engine/map.js';
import { getEffectiveHpRegen, getEffectiveManaRegen } from '../src/engine/modifiers.js';

function setup() {
  const engine = createEngine({ botEnabled: false });
  const { state } = engine;
  state.nextWaveAt = Infinity;
  const { hero } = state;
  hero.hp = 100;
  hero.mana = 20;
  return { ...engine, hero, home: state.map.bases[0], enemy: state.map.bases[1] };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${expected}, got ${actual}`);
}

test('the allied fountain refreshes the buff and regenerates percentages of max resources', () => {
  const { hero, home, issueStopCommand, update } = setup();
  Object.assign(hero, home, { maxHp: 800, maxMana: 400 });
  issueStopCommand();
  update(4);
  assert.equal(hero.modifiers.fountainRejuvenation.remaining, 3);
  near(getEffectiveHpRegen(hero), 41.5);
  near(getEffectiveManaRegen(hero), 26);
  near(hero.hp, 100 + 4 * 41.5);
  near(hero.mana, 20 + 4 * 26);
});

test('the buff grants exactly three seconds of regeneration after leaving the allied fountain', () => {
  const { hero, home, issueStopCommand, update } = setup();
  Object.assign(hero, home);
  issueStopCommand();
  update(0.01);
  Object.assign(hero, laneToWorld(-1100));
  issueStopCommand();
  const { hp, mana } = hero;
  update(2.997);
  near(hero.modifiers.fountainRejuvenation.remaining, 0.003);
  near(hero.hp, hp + 2.997 * 31.5);
  near(hero.mana, mana + 2.997 * 18.8);
  update(0.01);
  assert.equal(hero.modifiers.fountainRejuvenation, undefined);
  near(getEffectiveHpRegen(hero), 1.5);
  near(getEffectiveManaRegen(hero), 2);
  near(hero.hp, hp + 3 * 31.5 + 0.007 * 1.5);
  near(hero.mana, mana + 3 * 18.8 + 0.007 * 2);
});

test('the enemy fountain grants only base regeneration', () => {
  const { hero, enemy, issueStopCommand, state, update } = setup();
  state.entities.direFountain.alive = false;
  Object.assign(hero, enemy);
  issueStopCommand();
  update(1);
  assert.equal(hero.modifiers.fountainRejuvenation, undefined);
  near(hero.hp, 101.5);
  near(hero.mana, 22);
});

test('death removes fountain rejuvenation and respawning at home applies it again', () => {
  const { hero, home, issueStopCommand, update } = setup();
  Object.assign(hero, home);
  issueStopCommand();
  update(0.01);
  assert.ok(hero.modifiers.fountainRejuvenation);
  hero.hp = 0;
  update(0.005);
  assert.equal(hero.alive, false);
  assert.equal(hero.modifiers.fountainRejuvenation, undefined);
  update(4);
  assert.equal(hero.alive, true);
  assert.equal(hero.modifiers.fountainRejuvenation.remaining, 3);
});
