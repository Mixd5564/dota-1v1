import assert from 'node:assert/strict';
import test from 'node:test';
import { getAbilityStats } from '../src/engine/abilities.js';
import { GLYPH, WORLD } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createLaneMatch } from './laneMatch.js';
import { isWardPointWalkable, laneToWorld, map } from '../src/engine/map.js';
import { getMatchStats } from '../src/engine/matchStats.js';
import { canPlantTree, cutTree, findTreeAt, plantTree } from '../src/engine/trees.js';

function setup(botEnabled = false) {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled, random: () => .9 });
  const { state, state: { hero, entities: { direHero } } } = game;
  state.nextWaveAt = Infinity;
  return { ...game, hero, direHero };
}

test('Requiem finishing after an Intellect switch checks available mana', () => {
  const game = setup();
  const { hero, state } = game;
  game.sandboxAddGold(2000);
  assert.ok(game.buyItem(hero.id, 'power_treads'));
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.inventory[0].treadAttr, 'int');
  for (let i = 1; i < 6; i++) game.sandboxAddLevel();
  assert.ok(game.levelUpAbility(hero.id, 'requiem'));
  hero.souls = 6;
  const { mana, castPoint } = getAbilityStats(hero, 'R');
  hero.mana = mana;
  assert.ok(game.castAbility(hero.id, 'R'));
  const cast = hero.casting;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.casting, cast);
  assert.ok(hero.mana < mana);
  game.update(castPoint + .01);
  assert.ok(hero.mana >= 0);
  assert.equal(hero.casting, null);
  assert.equal(hero.abilityCooldowns.R, 0);
  assert.equal(state.soulWaves.length, 0);

  hero.mana = hero.maxMana;
  assert.ok(game.castAbility(hero.id, 'R'));
  assert.ok(game.useItem(hero.id, 0));
  game.update(castPoint + .01);
  assert.ok(hero.mana >= 0 && hero.abilityCooldowns.R > 0);
  assert.ok(state.soulWaves.length > 0);
});

for (const cause of ['expiry', 'another hero']) {
  test(`an approach stops before moving when the tree is lost to ${cause}`, () => {
    const game = setup();
    const { state, hero, direHero } = game;
    const point = laneToWorld(-490, 60);
    const tree = plantTree(state, point.x, point.y);
    assert.ok(tree);
    assert.ok(game.buyItem(hero.id, 'tango'));
    assert.ok(game.issueTangoCommand(0, tree.id));
    const origin = { x: hero.x, y: hero.y };
    if (cause === 'expiry') {
      tree.expireTimer = .001;
    } else {
      Object.assign(direHero, { x: tree.x + 45, y: tree.y });
      assert.ok(game.buyItem(direHero.id, 'tango'));
      assert.ok(game.issueTangoCommand(0, tree.id, direHero.id));
    }
    game.update(1 / 120);
    assert.equal(hero.treeOrder, null);
    assert.deepEqual({ x: hero.x, y: hero.y }, origin);
    assert.equal(hero.inventory[0].charges, 3);
    assert.equal(hero.modifiers.tango, undefined);
  });
}

test('planting checks the tree footprint, and invalid coordinates never select a tree', () => {
  const { state } = setup();
  const point = laneToWorld(-map.riverHalfWidth + 11, 300);
  const clear = laneToWorld(-map.riverHalfWidth + 13, 300);
  assert.ok(isWardPointWalkable(point.x, point.y));
  assert.equal(canPlantTree(state, point.x, point.y), false);
  assert.ok(canPlantTree(state, clear.x, clear.y));
  for (const { x, y } of [...map.bases, ...map.towers, { x: WORLD.width + 1, y: 1200 }]) {
    assert.equal(canPlantTree(state, x, y), false);
  }
  assert.equal(findTreeAt(state.trees, Number.NaN, 20), undefined);
  assert.equal(findTreeAt(state.trees, 20, Infinity), undefined);
});

test('a tree order routes around a dense copse that blocks direct sliding', () => {
  const game = setup();
  const { state, direHero } = game;
  const grove = laneToWorld(994, 382);
  const tree = state.trees.find((candidate) => Math.hypot(candidate.x - grove.x, candidate.y - grove.y) < 3);
  assert.ok(tree);
  Object.assign(direHero, laneToWorld(660, 81));
  game.issueStopCommand(direHero.id);
  assert.ok(game.buyItem(direHero.id, 'tango'));
  assert.ok(game.issueTangoCommand(0, tree.id, direHero.id));
  assert.ok(direHero.waypoints.length > 1);
  game.update(15);
  assert.equal(direHero.treeOrder, null);
  assert.equal(tree.alive, false);
  assert.equal(direHero.inventory[0].charges, 2);
});

test('the bot uses a ready Tango or Salve when an earlier slot is inactive', () => {
  const game = setup(true);
  const { direHero } = game;
  Object.assign(direHero, game.state.couriers.dire.base);
  game.issueStopCommand(direHero.id);
  game.update(.01);
  const tango = direHero.inventory[0];
  tango.backpackCooldown = 6;
  const salve = { id: 'salve', charges: 1, cooldown: 0, backpackCooldown: 6 };
  direHero.inventory[1] = salve;
  direHero.inventory[4] = { ...tango, backpackCooldown: 0 };
  direHero.inventory[5] = { id: 'salve', charges: 1, cooldown: 0 };
  Object.assign(direHero, laneToWorld(300), { hp: direHero.maxHp * .55 });
  game.issueStopCommand(direHero.id);
  game.update(1);
  assert.equal(tango.charges, 3);
  assert.equal(direHero.inventory[4].charges, 2);
  assert.ok(direHero.modifiers.tango);
  assert.ok(direHero.modifiers.salve);
  assert.equal(salve.charges, 1);
  assert.equal(direHero.inventory[5], null);
});

test('the hard bot can place a ready ward in a later slot while another ward is locked', () => {
  const game = createEngine({ mode: 'sandbox', botDifficulty: 'hard', random: () => .9 });
  const { state, state: { hero, entities: { direHero } } } = game;
  state.nextWaveAt = Infinity;
  Object.assign(hero, laneToWorld(-1100));
  game.issueStopCommand();
  Object.assign(direHero, laneToWorld(300));
  game.issueStopCommand(direHero.id);
  const locked = { id: 'observer_ward', charges: 1, cooldown: 0, backpackCooldown: 6 };
  direHero.inventory[0] = locked;
  direHero.inventory[5] = { ...locked, backpackCooldown: 0 };
  game.update(.05);
  assert.ok(state.wards.some((ward) => ward.team === 'dire'));
  assert.equal(direHero.inventory[5], null);
  assert.equal(locked.charges, 1);
});

test('non-finite and unrepresentable simulation steps leave the match clock intact', () => {
  const { state, update } = setup();
  for (const dt of [0, -1, Infinity, NaN, Number.MAX_VALUE]) update(dt);
  assert.equal(state.matchTime, 0);
  const { gpm, xpm, razeAccuracy } = getMatchStats(state, 'radiant');
  assert.deepEqual([gpm, xpm, razeAccuracy], [0, 0, 0]);
});

test('pause freezes timers and restart resets items, trees, glyph, effects and orders', () => {
  const game = setup();
  const { state, hero } = game;
  assert.ok(game.buyItem(hero.id, 'tango'));
  assert.ok(game.buyItem(hero.id, 'salve'));
  assert.ok(game.buyItem(hero.id, 'iron_branch'));
  const slot = (storage, index) => ({ storage, slot: index });
  assert.ok(game.moveItem(hero.id, slot('inventory', 2), slot('backpack', 0)));
  assert.ok(game.moveItem(hero.id, slot('backpack', 0), slot('inventory', 2)));
  assert.ok(game.useItem(hero.id, 1));
  const point = laneToWorld(-490, 60);
  const tree = plantTree(state, point.x, point.y);
  const stump = state.trees.find((candidate) => !candidate.isPlanted);
  cutTree(stump);
  assert.ok(game.triggerGlyph('radiant'));
  assert.ok(game.issueTpToFountain());
  hero.abilityCooldowns.Q = 5;
  const snapshot = () => ({
    matchTime: state.matchTime, nextRune: state.nextRuneAt, glyph: { ...state.glyph.radiant },
    tp: hero.tpChannel.remaining, tpCooldown: hero.tpSlot.cooldown,
    planted: tree.expireTimer, stump: stump.respawnTimer, salve: hero.modifiers.salve.remaining,
    backpack: hero.inventory[2].backpackCooldown, ability: hero.abilityCooldowns.Q,
    gold: hero.gold, targetX: hero.targetX,
  });
  const before = snapshot();
  game.setPaused(true);
  game.update(90);
  assert.equal(game.buyItem(hero.id, 'tango'), false);
  assert.equal(game.castAbility(hero.id, 'Q'), false);
  assert.equal(game.triggerGlyph('dire'), false);
  game.issueMoveCommand(point.x, point.y);
  game.issueStopCommand();
  assert.deepEqual(snapshot(), before);
  game.setPaused(false);
  game.update(.25);
  assert.ok(Math.abs(state.matchTime - .25) < 1e-8);
  assert.ok(Math.abs(hero.tpChannel.remaining - 2.75) < 1e-8);
  game.issueStopCommand();
  assert.ok(game.issueTangoCommand(0, tree.id));
  assert.ok(hero.treeOrder);
  game.startNewMatch({ mode: 'duel' });
  assert.notEqual(state.hero, hero);
  assert.equal(state.hero.treeOrder, null);
  assert.equal(state.hero.tpChannel, null);
  assert.ok(state.hero.inventory.every((item) => item === null));
  assert.deepEqual(state.hero.modifiers, {});
  assert.ok(state.trees.every((candidate) => candidate.alive && !candidate.isPlanted));
  assert.deepEqual(state.projectiles, []);
  assert.deepEqual(state.couriers.radiant.cargo, []);
  assert.equal(state.glyph.radiant.charges, GLYPH.initialCharges);
  assert.equal(state.glyph.radiant.readyAt - state.matchTime, GLYPH.rechargeTime);
});
