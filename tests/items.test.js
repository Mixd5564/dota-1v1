import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { createGameState } from '../src/engine/gameState.js';
import { laneToWorld } from '../src/engine/map.js';
import { getEffectiveHpRegen, getEffectiveManaRegen } from '../src/engine/modifiers.js';

function setup(options) {
  const engine = createLaneMatch({ botEnabled: false, mode: 'sandbox', ...options });
  engine.state.nextWaveAt = Infinity;
  return { ...engine, hero: engine.state.hero, dire: engine.state.entities.direHero };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

function shoot(state, target, attackerId, damage) {
  state.projectiles.push({ x: target.x, y: target.y, attackerId, targetId: target.id, damage, speed: 800 });
}

function collect(game, type) {
  const spot = game.state.map.runeSpots[0];
  Object.assign(game.hero, spot);
  const rune = { ...spot, type, id: 'test-rune' };
  game.state.runes[0] = rune;
  game.issueRuneCommand(rune.id);
  assert.equal(game.state.runes[0], null);
}

test('gold starts at 600 and accrues fractionally for both heroes during play', () => {
  const { hero, dire, update } = setup();
  assert.equal(hero.gold, 600);
  assert.equal(dire.gold, 600);
  update(0.5);
  near(hero.gold, 600.75);
  near(dire.gold, 600.75);
});

test('buy and sell validate gold and slots and preserve passive stats', () => {
  const { hero, buyItem, sellItem } = setup();
  const id = hero.id;
  assert.equal(buyItem(id, 'bottle'), false);
  assert.equal(buyItem(id, 'constructor'), false);
  hero.hp = 400;
  hero.mana = 180;
  assert.equal(buyItem(id, 'iron_branch'), true);
  assert.equal(hero.gold, 550);
  assert.deepEqual([hero.maxHp, hero.maxMana, hero.attackDamage, hero.armor], [622, 292, 53, 2 + 1 / 6]);
  near(hero.hp / hero.maxHp, 400 / 600);
  near(hero.mana / hero.maxMana, 180 / 280);
  for (const part of ['circlet', 'slippers', 'recipe_wraith_band']) assert.ok(buyItem(id, part));
  assert.deepEqual([hero.maxHp, hero.maxMana, hero.attackDamage, hero.armor], [666, 316, 58, 4.5]);
  assert.equal(sellItem(id, 1), true);
  assert.equal(hero.gold, 550);
  assert.equal(sellItem(id, 0), true);
  near(hero.hp, 400);
  near(hero.mana, 180);
  assert.equal(hero.attackDamage, 52);
  near(hero.armor, 2);
  assert.equal(sellItem(id, 0), false);

  hero.gold = 3000;
  assert.equal(buyItem(id, 'bottle'), true);
  assert.equal(buyItem(id, 'bottle'), false);
  for (let i = 0; i < 5; i++) assert.equal(buyItem(id, 'iron_branch'), true);
  assert.equal(hero.inventory.length, 6);
  for (let i = 0; i < 3; i++) assert.equal(buyItem(id, 'iron_branch'), true);
  assert.ok(hero.backpack.every((item) => item?.id === 'iron_branch'));
  assert.equal(buyItem(id, 'tango'), true);
  assert.equal(hero.stash[0].id, 'tango');
  for (let i = 1; i < hero.stash.length; i++) assert.equal(buyItem(id, 'iron_branch'), true);
  assert.equal(buyItem(id, 'faerie_fire'), false);
  assert.equal(sellItem(id, 6), false);
});

test('boots give a single speed bonus until the last pair is sold', () => {
  const { hero, buyItem, sellItem } = setup();
  hero.gold = 1100;
  assert.equal(buyItem(hero.id, 'boots'), true);
  assert.equal(buyItem(hero.id, 'boots'), true);
  assert.equal(hero.moveSpeed, 350);
  sellItem(hero.id, 0);
  assert.equal(hero.moveSpeed, 350);
  sellItem(hero.id, 1);
  assert.equal(hero.moveSpeed, 305);
});

test('Tango survives damage, Faerie Fire heals and removes its bonus, and Salve breaks on tower damage', () => {
  const { state, hero, buyItem, useItem, issueTangoCommand, update } = setup();
  for (const id of ['tango', 'faerie_fire', 'salve']) buyItem(hero.id, id);
  const [first, second, third] = state.trees;
  const eat = (tree) => {
    Object.assign(hero, { x: tree.x + 45, y: tree.y });
    assert.equal(issueTangoCommand(0, tree.id), true);
  };
  hero.hp = 200;
  assert.equal(hero.attackDamage, 54);
  assert.equal(useItem(hero.id, 1), true);
  assert.equal(hero.hp, 285);
  assert.equal(hero.inventory[1], null);
  assert.equal(hero.attackDamage, 52);
  eat(first);
  assert.equal(hero.inventory[0].charges, 2);
  assert.equal(hero.modifiers.tango.remaining, 16);
  assert.equal(useItem(hero.id, 2), true);
  assert.equal(hero.inventory[2], null);
  assert.equal(hero.modifiers.salve.remaining, 13);
  near(getEffectiveHpRegen(hero), 38.5);
  shoot(state, hero, 'direT1', 10);
  update(0.01);
  assert.equal(hero.modifiers.salve, undefined);
  near(getEffectiveHpRegen(hero), 8.5);
  eat(second);
  eat(third);
  assert.equal(hero.inventory[0], null);
});

test('Bottle consumes charges for healing, refills to two from Water and refills under the fountain aura', () => {
  const game = setup();
  const { hero, state, buyItem, useItem, issueStopCommand, update } = game;
  hero.gold = 675;
  assert.equal(buyItem(hero.id, 'bottle'), true);
  const bottle = hero.inventory[0];
  assert.equal(bottle.charges, 3);
  hero.hp = 180;
  hero.mana = 20;
  assert.equal(useItem(hero.id, 0), true);
  assert.equal(hero.modifiers.bottle.remaining, 2.7);
  assert.equal(useItem(hero.id, 0), true);
  assert.equal(bottle.charges, 1);
  near(getEffectiveHpRegen(hero), 41.5);
  near(getEffectiveManaRegen(hero), 24);
  shoot(state, hero, 'direHero', 1);
  update(0.01);
  assert.equal(hero.modifiers.bottle, undefined);
  const { hp, mana } = hero;
  collect(game, 'water');
  assert.equal(bottle.charges, 2);
  near(hero.hp, hp + 40);
  near(hero.mana, mana + 80);

  Object.assign(hero, state.map.bases[0]);
  issueStopCommand();
  update(0.01);
  Object.assign(hero, laneToWorld(-1100));
  issueStopCommand();
  assert.equal(useItem(hero.id, 0), true);
  assert.equal(bottle.charges, 2);
  update(0.01);
  assert.ok(hero.modifiers.fountainRejuvenation);
  assert.equal(bottle.charges, 3);
});

test('Bottle stores one power rune and activates it manually or automatically at 90 seconds', () => {
  const game = setup();
  const { hero, buyItem, useItem, update } = game;
  hero.gold = 675;
  buyItem(hero.id, 'bottle');
  const bottle = hero.inventory[0];
  bottle.charges = 0;
  collect(game, 'dd');
  assert.equal(hero.modifiers.dd, undefined);
  assert.equal(bottle.storedRune, 'dd');
  assert.equal(bottle.storedRuneTimer, 90);
  collect(game, 'haste');
  assert.equal(hero.modifiers.dd.remaining, 45);
  assert.equal(bottle.storedRune, 'haste');
  assert.equal(useItem(hero.id, 0), true);
  assert.equal(hero.modifiers.haste.remaining, 22);
  assert.equal(bottle.storedRune, null);
  assert.equal(bottle.charges, 3);
  bottle.charges = 1;
  collect(game, 'arcane');
  update(89.99);
  near(bottle.storedRuneTimer, 0.01);
  assert.equal(hero.modifiers.arcane, undefined);
  update(0.01);
  assert.equal(bottle.storedRune, null);
  assert.equal(bottle.charges, 3);
  assert.equal(hero.modifiers.arcane.remaining, 50);
});

test('the second hero kill awards gold, freezes simulation and a rematch clears all match data', () => {
  const { hero, dire, state, buyItem, issueMoveCommand, resetMatch, update } = setup({ mode: 'duel' });
  buyItem(hero.id, 'iron_branch');
  state.runes[0] = { ...state.map.runeSpots[0], id: 'leftover', type: 'water' };
  shoot(state, dire, hero.id, 1000);
  update(0.01);
  assert.equal(state.score.radiant, 1);
  assert.equal(state.matchResult, null);
  near(hero.gold, 750 + state.matchTime * 1.5);
  update(4);
  assert.equal(dire.alive, true);
  shoot(state, dire, hero.id, 1000);
  update(2);
  assert.deepEqual(state.matchResult, { winner: 'radiant', reason: 'kills', matchTime: state.matchTime });
  assert.equal(state.score.radiant, 2);
  near(hero.gold, 950 + state.matchTime * 1.5);
  assert.ok(state.matchTime < 4.03);
  const frozen = structuredClone(state);
  assert.equal(buyItem(hero.id, 'tango'), false);
  issueMoveCommand(400, 400);
  update(60);
  assert.deepEqual(state, frozen);
  resetMatch();
  assert.notEqual(state.hero, hero);
  assert.deepEqual(state, createGameState());
});

test('destroying a T1 ends the match for the opposing team', () => {
  const { dire, state, update } = setup({ mode: 'duel' });
  const tower = state.entities.radiantT1;
  shoot(state, tower, dire.id, 5000);
  update(1);
  assert.equal(tower.alive, false);
  assert.deepEqual(state.matchResult, { winner: 'dire', reason: 'tower', matchTime: state.matchTime });
  assert.equal(state.score.dire, 0);
});

test('the first winning kill stops later projectiles in the same tick', () => {
  const { hero, dire, state, update } = setup({ mode: 'duel' });
  Object.assign(state.score, { radiant: 1, dire: 1 });
  shoot(state, hero, dire.id, 1000);
  shoot(state, dire, hero.id, 1000);
  update(0.005);
  assert.equal(state.matchResult.winner, 'dire');
  assert.deepEqual(state.score, { radiant: 1, dire: 2 });
  assert.equal(dire.alive, true);
  assert.equal(state.projectiles.length, 1);
});

test('Dire pays for its starter items at the fountain and uses available healing in lane', () => {
  const { hero, dire, issueStopCommand, resetMatch, state, update } = setup({ botEnabled: true });
  Object.assign(dire, state.couriers.dire.base);
  issueStopCommand(dire.id);
  update(0.01);
  assert.deepEqual(dire.inventory.map((item) => item?.id ?? null), ['tango', 'faerie_fire', 'iron_branch', 'iron_branch', null, null]);
  near(dire.gold, 345.015);
  dire.gold = 1700;
  for (let frame = 0; frame < 36 && !dire.inventory.some((item) => item?.id === 'bottle'); frame++) {
    Object.assign(dire, state.couriers.dire.base);
    issueStopCommand(dire.id);
    update(.05);
  }
  const bottle = dire.inventory.find((item) => item?.id === 'bottle');
  assert.ok(bottle);
  Object.assign(hero, laneToWorld(-1100));
  const lane = laneToWorld(280);
  const tree = state.trees.filter((candidate) => candidate.biome === 'dire')
    .sort((a, b) => Math.hypot(a.x - lane.x, a.y - lane.y) - Math.hypot(b.x - lane.x, b.y - lane.y))[0];
  const angle = Math.atan2(lane.y - tree.y, lane.x - tree.x);
  Object.assign(dire, { x: tree.x + Math.cos(angle) * 55, y: tree.y + Math.sin(angle) * 55 });
  issueStopCommand();
  issueStopCommand(dire.id);
  delete dire.modifiers.fountainRejuvenation;
  dire.hp = dire.maxHp * 0.22;
  dire.mana = dire.maxMana * 0.4;
  update(0.4);
  assert.equal(dire.inventory[1], null);
  assert.equal(dire.inventory[0].charges, 2);
  assert.equal(bottle.charges, 2);
  assert.ok(dire.modifiers.tango && dire.modifiers.bottle);
  resetMatch();
  update(0.01);
  const restarted = state.entities.direHero;
  assert.ok([...restarted.inventory, ...state.couriers.dire.cargo].some((item) => item?.id === 'tango'));
});
