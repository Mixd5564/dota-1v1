import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { getAvailableItems } from '../src/engine/items.js';
import { getNextAffordableQuickbuyItem, getQuickbuyComponents } from '../src/engine/quickbuy.js';

test('Quickbuy plans components by multiplicity and accounts for Power Treads alternatives', () => {
  assert.deepEqual(getQuickbuyComponents('power_treads', []), ['boots', 'gloves', 'belt_of_strength']);
  assert.deepEqual(getQuickbuyComponents('power_treads', [{ id: 'boots' }]), ['gloves', 'belt_of_strength']);
  assert.deepEqual(getQuickbuyComponents('magic_wand', ['iron_branch']), ['magic_stick', 'iron_branch', 'recipe_magic_wand']);
  assert.deepEqual(getQuickbuyComponents('magic_wand', ['magic_stick', 'iron_branch', 'iron_branch']), ['recipe_magic_wand']);
  assert.deepEqual(getQuickbuyComponents('magic_wand', ['magic_wand']), []);
  assert.deepEqual(getQuickbuyComponents('tango', ['tango']), ['tango']);
  assert.deepEqual(getQuickbuyComponents('missing'), []);
  assert.equal(getNextAffordableQuickbuyItem('magic_wand', [], 50), 'iron_branch');
  assert.equal(getNextAffordableQuickbuyItem('magic_wand', [], 149, (item) => item !== 'iron_branch'), null);
  assert.equal(getNextAffordableQuickbuyItem('power_treads', ['boots'], 449), null);
  assert.equal(getNextAffordableQuickbuyItem('power_treads', ['boots', 'robe'], 450), 'gloves');
});

test('Quickbuy assembles using inventory, stash and courier without double-paying or double-delivering', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { state } = engine;
  const { hero, couriers: { radiant: courier } } = state;
  const spawn = { x: hero.x, y: hero.y };
  Object.assign(hero, courier.base, { gold: 950 });
  assert.ok(engine.buyItem(hero.id, 'magic_stick'));
  const stick = hero.inventory[0];
  stick.charges = 7;
  Object.assign(hero, spawn);
  assert.ok(engine.pinQuickbuy('magic_wand'));
  assert.equal(engine.buyQuickbuy('magic_wand'), false);
  assert.ok(engine.buyQuickbuy('iron_branch'));
  assert.ok(engine.commandCourierDeliver(hero.team));
  assert.ok(engine.buyQuickbuy());
  assert.deepEqual(getQuickbuyComponents('magic_wand', getAvailableItems(hero, state)), ['recipe_magic_wand']);
  assert.ok(engine.buyQuickbuy());
  assert.equal(hero.gold, 500);
  assert.equal(courier.cargo.length, 1);
  engine.update(15);
  assert.ok(engine.commandCourierDeliver(hero.team));
  engine.update(40);
  assert.equal(courier.cargo.length, 0);
  const wand = hero.inventory.find((item) => item?.id === 'magic_wand');
  assert.equal(wand.charges, 7);
  assert.equal(hero.quickbuyTarget, null);
  const sounds = engine.consumeSoundEvents();
  assert.equal(sounds.filter(({ id }) => id === 'buy').length, 1);
  assert.equal(sounds.filter(({ id }) => id === 'quickbuy_confirm').length, 3);
});

test('direct target purchases clear Quickbuy and repeated TP purchases respect shop location', () => {
  const engine = createLaneMatch({ botEnabled: false });
  const { hero, map } = engine.state;
  hero.gold = 1700;
  assert.ok(engine.pinQuickbuy('power_treads'));
  assert.ok(engine.buyItem(hero.id, 'power_treads'));
  assert.equal(hero.quickbuyTarget, null);
  assert.ok(engine.buyItem(hero.id, 'tp_scroll'));
  assert.equal(hero.stash.find((item) => item?.id === 'tp_scroll').charges, 1);
  assert.equal(hero.tpSlot.charges, 1);
  Object.assign(hero, map.bases[0]);
  assert.ok(engine.buyItem(hero.id, 'tp_scroll'));
  assert.equal(hero.tpSlot.charges, 2);
  assert.ok(engine.pinQuickbuy('tp_scroll'));
  engine.resetMatch();
  assert.equal(engine.state.hero.quickbuyTarget, null);
});
