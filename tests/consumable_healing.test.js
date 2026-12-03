import assert from 'node:assert/strict';
import test from 'node:test';
import { getAbilityStats } from '../src/engine/abilities.js';
import { updateWaves } from '../src/engine/creeps.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld } from '../src/engine/map.js';
import { getEffectiveHpRegen } from '../src/engine/modifiers.js';
import { getItemIcon, ICONS } from '../src/ui/icons.js';
import { fogFilter } from '../server/fogFilter.js';

function setup() {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => 0.9 });
  const { state, state: { hero } } = game;
  state.nextWaveAt = Infinity;
  return { ...game, hero };
}

function buy(game, id) {
  assert.ok(game.buyItem(game.hero.id, id));
  return game.hero.inventory.findLastIndex((item) => item?.id === id);
}

function eatTree(game, planted = false) {
  const { state, hero } = game;
  let tree;
  if (planted) {
    const branch = buy(game, 'iron_branch');
    Object.assign(hero, laneToWorld(-295));
    const point = laneToWorld(-295, 64);
    assert.ok(game.issuePlantCommand(branch, point.x, point.y));
    tree = state.trees.at(-1);
    assert.ok(tree.isPlanted);
  } else {
    tree = state.trees.find((candidate) => candidate.alive && !candidate.isPlanted);
    Object.assign(hero, { x: tree.x + 45, y: tree.y });
  }
  const slot = hero.inventory.findIndex((item) => item?.id === 'tango');
  assert.ok(game.issueTangoCommand(slot, tree.id));
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

for (const [planted, duration, total] of [[false, 16, 112], [true, 32, 224]]) {
  test(`Tango restores ${total} HP over ${duration} seconds`, () => {
    const game = setup();
    const { hero } = game;
    buy(game, 'tango');
    eatTree(game, planted);
    assert.equal(hero.modifiers.tango.remaining, duration);
    Object.assign(hero, { hp: 100, hpRegen: 0 });
    assert.equal(getEffectiveHpRegen(hero), 7);
    game.update(duration - .005);
    assert.ok(hero.modifiers.tango);
    game.update(.01);
    assert.equal(hero.modifiers.tango, undefined);
    near(hero.hp, 100 + total);
  });
}

for (const [firstPlanted, elapsed, before, secondPlanted, after, duration] of [
  [false, 6, 10, false, 16, 16],
  [true, 7, 25, false, 25, 32],
  [false, 6, 10, true, 32, 32],
]) {
  test(`Tango with ${before}s left and a ${secondPlanted ? 'planted' : 'map'} tree leaves ${after}s`, () => {
    const game = setup();
    const { hero } = game;
    buy(game, 'tango');
    eatTree(game, firstPlanted);
    game.update(elapsed);
    near(hero.modifiers.tango.remaining, before);
    eatTree(game, secondPlanted);
    near(hero.modifiers.tango.remaining, after);
    assert.equal(hero.modifiers.tango.duration, duration);
    assert.equal(getEffectiveHpRegen(hero) - hero.hpRegen, 7);
    assert.equal(hero.inventory[0].charges, 1);
  });
}

test('Healing Salve refreshes to 13 seconds and heals exactly 390 HP over that duration', () => {
  const game = setup();
  const { hero } = game;
  const slot = buy(game, 'salve');
  assert.equal(buy(game, 'salve'), slot);
  Object.assign(hero, { hp: 100, hpRegen: 0 });
  assert.ok(game.useItem(hero.id, slot));
  assert.equal(hero.inventory[slot].charges, 1);
  game.update(3);
  near(hero.modifiers.salve.remaining, 10);
  near(hero.hp, 190);
  assert.ok(game.useItem(hero.id, slot));
  assert.equal(hero.modifiers.salve.remaining, 13);
  assert.equal(getEffectiveHpRegen(hero), 30);
  assert.ok(hero.inventory.every((item) => item?.id !== 'salve'));
  game.update(13.01);
  assert.equal(hero.modifiers.salve, undefined);
  near(hero.hp, 580);
});

function useBoth(game) {
  const { hero } = game;
  buy(game, 'tango');
  const salve = buy(game, 'salve');
  eatTree(game);
  assert.ok(game.useItem(hero.id, salve));
  assert.equal(getEffectiveHpRegen(hero) - hero.hpRegen, 37);
}

for (const [label, attackerId, damage, breaksSalve] of [
  ['an enemy hero', 'direHero', 40, true],
  ['an enemy T1', 'direT1', 40, true],
  ['a lane creep', 'dire-1-0', 40, false],
  ['an enemy hero for zero damage', 'direHero', 0, false],
]) {
  test(`an attack from ${label} ${breaksSalve ? 'breaks Healing Salve' : 'preserves Healing Salve'} and preserves Tango`, () => {
    const game = setup();
    const { state, hero } = game;
    state.nextWaveAt = 0;
    updateWaves(state, 0);
    useBoth(game);
    state.projectiles.push({ x: hero.x, y: hero.y, attackerId, targetId: hero.id, damage, speed: 800 });
    game.update(1 / 120);
    assert.equal(hero.hitAt !== undefined, damage > 0);
    assert.equal(Boolean(hero.modifiers.salve), !breaksSalve);
    assert.ok(hero.modifiers.tango);
    assert.equal(getEffectiveHpRegen(hero) - hero.hpRegen, breaksSalve ? 7 : 37);
  });
}

test('enemy spell damage breaks Healing Salve and spending mana preserves both buffs', () => {
  const game = setup();
  const { state, hero } = game;
  const enemy = state.entities.direHero;
  useBoth(game);
  assert.ok(game.levelUpAbility(hero.id, 'raze'));
  const { castPoint, distance } = getAbilityStats(hero, 'Q');
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(castPoint + .01);
  assert.ok(hero.mana < hero.maxMana);
  assert.ok(hero.modifiers.tango && hero.modifiers.salve);

  Object.assign(enemy, { x: hero.x - distance, y: hero.y, angle: 0 });
  assert.ok(game.levelUpAbility(enemy.id, 'raze'));
  assert.ok(game.castAbility(enemy.id, 'Q'));
  game.update(castPoint + .01);
  assert.ok(hero.hitAt > 0);
  assert.equal(hero.modifiers.salve, undefined);
  assert.ok(hero.modifiers.tango);
});

test('Clarity costs 50, stacks through Quickbuy and refreshes 25 seconds of six mana per second', () => {
  const game = setup();
  const { hero, state } = game;
  const initialGold = hero.gold;
  const slot = buy(game, 'clarity');
  assert.equal(hero.gold, initialGold - 50);
  assert.ok(game.pinQuickbuy('clarity'));
  assert.ok(game.buyQuickbuy());
  assert.equal(hero.gold, initialGold - 100);
  assert.equal(hero.inventory[slot].charges, 2);
  assert.equal(getItemIcon(hero.inventory[slot]), 'clarity');
  assert.match(ICONS.clarity, /\/assets\/icons\/item_clarity\.png$/);
  Object.assign(hero, { mana: 20, manaRegen: 0, maxMana: 500 });
  assert.ok(game.useItem(hero.id, slot));
  assert.equal(hero.inventory[slot].charges, 1);
  const cue = fogFilter(state, 'radiant').soundEvents.find(({ id, variant }) => id === 'consume' && variant === 'clarity');
  assert.equal(cue.unitId, hero.id);
  game.update(5);
  near(hero.mana, 50);
  near(hero.modifiers.clarity.remaining, 20);
  assert.ok(game.useItem(hero.id, slot));
  assert.equal(hero.inventory[slot], null);
  assert.equal(hero.modifiers.clarity.remaining, 25);
  game.update(25);
  near(hero.mana, 200);
  assert.equal(hero.modifiers.clarity, undefined);
  const replacement = buy(game, 'clarity');
  assert.ok(game.sellItem(hero.id, replacement, 'inventory'));
  assert.equal(hero.inventory[replacement], null);
});

for (const [kind, breaksClarity] of [['hero', true], ['tower', true], ['creep', false], ['neutral', false]]) {
  test(`Clarity ${breaksClarity ? 'breaks' : 'continues'} after damage from a ${kind}`, () => {
    const game = setup();
    const { state, hero } = game;
    state.nextWaveAt = 0;
    updateWaves(state, 0);
    game.sandboxSpawnNeutrals();
    const enemy = state.units.find(({ type, team }) => type === kind && team !== hero.team);
    assert.ok(enemy);
    const slot = buy(game, 'clarity');
    assert.ok(game.useItem(hero.id, slot));
    state.projectiles.push({ attackerId: enemy.id, targetId: hero.id, x: hero.x, y: hero.y, speed: 800, damage: 40 });
    game.update(1 / 120);
    assert.ok(hero.hitAt !== undefined);
    assert.equal(Boolean(hero.modifiers.clarity), !breaksClarity);
  });
}
