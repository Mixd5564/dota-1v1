import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { getMoveSpeed, toWorldSpeed } from '../src/engine/modifiers.js';
import { distanceBetween } from '../src/engine/movement.js';

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

function runHero(engine, hero) {
  engine.state.nextWaveAt = Infinity;
  const side = hero.team === 'radiant' ? -1 : 1;
  const start = laneToWorld(side * 850);
  const end = laneToWorld(side * 400);
  Object.assign(hero, start);
  engine.issueMoveCommand(end.x, end.y, hero.id);
  engine.update(1);
  return distanceBetween(hero, start);
}

test('both heroes start at 305 MS and the movement tick converts logical MS to px/s', () => {
  for (const team of ['radiant', 'dire']) {
    const engine = createLaneMatch({ botEnabled: false });
    const hero = engine.state.entities[`${team}Hero`];
    assert.equal(getMoveSpeed(hero), 305);
    near(toWorldSpeed(getMoveSpeed(hero)), 167.75);
    near(runHero(engine, hero), 167.75);
  }
});

test('Boots grant 350 logical MS and 192.5 px/s on the map', () => {
  const engine = createLaneMatch({ botEnabled: false, mode: 'sandbox' });
  const { hero } = engine.state;
  assert.equal(engine.buyItem(hero.id, 'boots'), true);
  assert.equal(getMoveSpeed(hero), 350);
  near(runHero(engine, hero), 192.5);
});

test('movement caps apply to slows and bonuses while Haste ignores slows', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { hero, map } = engine.state;
  hero.modifiers.razeStack = { remaining: 7, stacks: 3, slow: 0.8 };
  hero.modifiers.requiemSlow = { remaining: 2.5, slow: 0.25 };
  assert.equal(getMoveSpeed(hero), 100);
  near(runHero(engine, hero), 55);
  assert.equal(getMoveSpeed({ ...hero, moveSpeed: 700, modifiers: {} }), 550);

  const rune = { ...map.runeSpots[0], id: 'haste-test', type: 'haste' };
  engine.state.runes[0] = rune;
  Object.assign(hero, { x: rune.x, y: rune.y });
  engine.issueRuneCommand(rune.id);
  assert.equal(getMoveSpeed(hero), 550);
  near(runHero(engine, hero), 302.5);
});

test('melee and ranged creeps travel 178.75 px/s, between the two hero speeds', () => {
  const engine = createLaneMatch({ botEnabled: false });
  engine.update(1);
  const creeps = ['radiant-1-0', 'radiant-1-3'].map((id) => engine.state.entities[id]);
  const starts = creeps.map(({ x, y }) => ({ x, y }));
  engine.update(0.5);
  for (const [index, creep] of creeps.entries()) {
    assert.equal(getMoveSpeed(creep), 325);
    const speed = distanceBetween(creep, starts[index]) / 0.5;
    near(speed, 178.75);
    assert.ok(speed > toWorldSpeed(305) && speed < toWorldSpeed(350));
  }
});
