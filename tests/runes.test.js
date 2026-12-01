import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { getZone, laneToWorld } from '../src/engine/map.js';
import { getAttackDamage, getEffectiveHpRegen, getEffectiveManaRegen, getMoveSpeed } from '../src/engine/modifiers.js';

function setup(options) {
  const engine = createLaneMatch({ botEnabled: false, random: () => 0, ...options });
  engine.state.nextWaveAt = Infinity;
  return { ...engine, hero: engine.state.hero };
}

function placeRune(game, type, index = 0) {
  const rune = { ...game.state.map.runeSpots[index], type, id: `test-${type}-${index}` };
  game.state.runes[index] = rune;
  return rune;
}

function collect(game, type, index = 0) {
  const rune = placeRune(game, type, index);
  Object.assign(game.hero, { x: rune.x, y: rune.y });
  game.issueRuneCommand(rune.id);
  assert.equal(game.state.runes[index], null);
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

test('water spawns at 2 and 4 minutes on both river spots, then each power spawn uses one spot', () => {
  const game = setup();
  const { state } = game;
  const [upper, lower] = state.map.runeSpots;
  const mid = laneToWorld(0);
  assert.ok(upper.x < mid.x && upper.y < mid.y && lower.x > mid.x && lower.y > mid.y);
  for (const spot of [upper, lower]) {
    assert.equal(getZone(spot.x, spot.y), 'river');
    near(Math.hypot(spot.x - mid.x, spot.y - mid.y), 360);
  }
  game.update(119.99);
  assert.deepEqual(state.runes, [null, null]);
  game.update(0.01);
  assert.deepEqual(state.runes.map(({ type }) => type), ['water', 'water']);
  const first = state.runes.slice();
  game.update(120);
  assert.deepEqual(state.runes.map(({ type }) => type), ['water', 'water']);
  assert.notEqual(state.runes[0], first[0]);
  assert.notEqual(state.runes[1], first[1]);
  const secondSpot = state.runes[1];
  game.update(120);
  assert.equal(state.runes[0].type, 'dd');
  assert.equal(state.runes[1], secondSpot);
  const power = state.runes[0];
  game.update(120);
  assert.notEqual(state.runes[0], power);
  assert.equal(state.runes[1], secondSpot);
});

test('a rune order paths to pickup at 70 px while ordinary movement picks up at 48 px', () => {
  const game = setup();
  const { hero } = game;
  const rune = placeRune(game, 'water');
  Object.assign(hero, laneToWorld(0, -200), { hp: 100, mana: 20 });
  game.issueStopCommand();
  assert.equal(game.getRuneAt(rune.x, rune.y), rune);
  game.issueRuneCommand(rune.id);
  assert.equal(hero.runeTargetId, rune.id);
  game.update(1);
  const distance = Math.hypot(hero.x - rune.x, hero.y - rune.y);
  assert.ok(distance > 48 && distance <= 70);
  assert.equal(hero.runeTargetId, null);
  assert.equal(game.state.runes[0], null);
  near(hero.hp, 141.5);
  near(hero.mana, 102);

  const second = placeRune(game, 'water');
  game.update(0.01);
  assert.equal(game.state.runes[0], second);
  game.issueMoveCommand(second.x, second.y);
  game.update(0.35);
  assert.equal(game.state.runes[0], null);
});

test('DD adds 80% base attack damage, and Haste ignores Boots and slows', () => {
  const game = setup({ mode: 'sandbox' });
  const { hero } = game;
  game.buyItem(hero.id, 'iron_branch');
  game.buyItem(hero.id, 'boots');
  collect(game, 'dd');
  near(getAttackDamage(hero), 53 + 52 * 0.8);
  assert.equal(hero.modifiers.dd.remaining, 45);
  hero.modifiers.razeStack = { remaining: 7, slow: 0.3 };
  collect(game, 'haste');
  assert.equal(hero.modifiers.haste.remaining, 22);
  assert.equal(getMoveSpeed(hero), 550);
  game.update(22);
  assert.equal(getMoveSpeed(hero), 350);
  assert.ok(hero.modifiers.dd);
  game.update(23);
  assert.equal(getAttackDamage(hero), 53);
});

test('Regeneration grants six percent of both resources and breaks on enemy hero damage', () => {
  const game = setup();
  const { hero, state } = game;
  Object.assign(hero, { hp: 100, mana: 20 });
  collect(game, 'regen');
  assert.equal(hero.modifiers.regen.remaining, 30);
  near(getEffectiveHpRegen(hero), 37.5);
  near(getEffectiveManaRegen(hero), 18.8);
  game.update(1);
  near(hero.hp, 137.5);
  near(hero.mana, 38.8);
  state.projectiles.push({ x: hero.x, y: hero.y, targetId: hero.id, attackerId: 'direHero', damage: 10, speed: 800 });
  game.update(0.01);
  assert.equal(hero.modifiers.regen, undefined);
  near(getEffectiveHpRegen(hero), 1.5);
  near(getEffectiveManaRegen(hero), 2);
});

test('Arcane changes actual cast costs and cooldowns', () => {
  const game = setup();
  const { hero } = game;
  collect(game, 'arcane');
  assert.equal(hero.modifiers.arcane.remaining, 50);
  game.levelUpAbility(hero.id, 'raze');
  hero.mana = 60;
  hero.manaRegen = 0;
  assert.equal(game.castAbility(hero.id, 'Q'), true);
  game.update(0.55);
  near(hero.mana, 7.5);
  near(hero.abilityCooldowns.Q, 7.5);
});

test('Dire paths to the nearest available rune when the lane is safe', () => {
  const game = setup({ botEnabled: true });
  const bot = game.state.entities.direHero;
  Object.assign(game.hero, laneToWorld(-1100));
  game.issueStopCommand();
  Object.assign(bot, laneToWorld(0, -160));
  const nearRune = placeRune(game, 'water');
  placeRune(game, 'water', 1);
  game.update(0.01);
  assert.equal(bot.runeTargetId, nearRune.id);
  game.update(1);
  assert.equal(game.state.runes[0], null);
  assert.equal(game.state.runes[1]?.type, 'water');
});
