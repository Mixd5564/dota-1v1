import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { getItemPrice, getStashSellPrice } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';
import { getNetWorth } from '../src/engine/matchStats.js';

function setup(mode = 'duel') {
  const game = createEngine({ mode, botEnabled: false, random: () => .9 });
  const { state, state: { hero, couriers: { radiant: courier } } } = game;
  state.nextWaveAt = Infinity;
  hero.gold = 5000;
  const place = ({ x, y }) => {
    Object.assign(hero, { x, y });
    game.issueStopCommand();
  };
  place(courier.base);
  const buy = (id) => assert.equal(game.buyItem(hero.id, id), true);
  const move = (from, fromSlot, to, toSlot) =>
    game.moveItem(hero.id, { storage: from, slot: fromSlot }, { storage: to, slot: toSlot });
  const worth = () => getNetWorth(hero, courier) - hero.gold;
  return { game, state, hero, courier, place, buy, move, worth };
}

for (const [id, pack, cost] of [['tango', 3, 90], ['salve', 1, 100]]) {
  test(`${id} stacks in inventory and backpack, and sale reflects the actual charges`, () => {
    const { game, state, hero, move, buy, place, worth } = setup();
    buy(id);
    buy(id);
    assert.equal(hero.inventory.filter(Boolean).length, 1);
    const stack = hero.inventory[0];
    assert.equal(stack.charges, 2 * pack);
    assert.ok(move('inventory', 0, 'backpack', 0));
    buy(id);
    assert.equal(hero.backpack[0], stack);
    assert.equal(stack.charges, 3 * pack);
    assert.equal(worth(), 3 * cost + 100);
    assert.ok(move('backpack', 0, 'inventory', 0));
    if (id === 'tango') {
      const tree = state.trees.find((candidate) => candidate.biome === 'radiant');
      place({ x: tree.x + 45, y: tree.y });
      assert.ok(game.issueTangoCommand(0, tree.id));
    } else assert.ok(game.useItem(hero.id, 0));
    assert.equal(stack.charges, 3 * pack - 1);
    const remaining = cost * stack.charges / pack;
    assert.equal(worth(), remaining + 100);
    const gold = hero.gold;
    assert.ok(game.sellItem(hero.id, 0));
    assert.equal(hero.gold, gold + remaining / 2);
  });

  test(`${id} merges on courier delivery and when dragging two stacks together`, () => {
    const { game, state, hero, courier, move, buy, place, worth } = setup();
    buy(id);
    place(laneToWorld(-295));
    buy(id);
    buy(id);
    assert.equal(hero.stash[0].charges, pack * 2);
    assert.equal(hero.stash.filter(Boolean).length, 1);
    assert.equal(worth(), 3 * cost + 100);
    assert.ok(game.commandCourierDeliver('radiant'));
    assert.equal(courier.cargo[0].charges, pack * 2);
    assert.equal(worth(), 3 * cost + 100);
    Object.assign(courier, { x: hero.x, y: hero.y });
    game.update(.01);
    assert.equal(hero.inventory[0].charges, pack * 3);
    assert.deepEqual(courier.cargo, []);

    buy(id);
    assert.equal(move('stash', 0, 'backpack', 0), false);
    place(courier.base);
    assert.ok(move('stash', 0, 'backpack', 0));
    assert.equal(hero.backpack[0].charges, pack);
    place(laneToWorld(-295));
    assert.ok(move('backpack', 0, 'inventory', 0));
    assert.equal(hero.backpack[0], null);
    assert.equal(hero.inventory[0].charges, pack * 4);
    assert.equal(worth(), 4 * cost + 100);
    assert.equal(hero.inventory[0].backpackCooldown, 6);
    assert.equal(game.useItem(hero.id, 0), false);
  });
}

test('stacked stash purchases keep their individual refund windows', () => {
  const { game, state, hero, buy, place } = setup();
  place(laneToWorld(-295));
  buy('salve');
  buy('tango');
  game.update(11);
  buy('salve');
  buy('tango');
  assert.equal(getStashSellPrice(hero.stash[0], state.matchTime), 150);
  assert.equal(getStashSellPrice(hero.stash[1], state.matchTime), 135);
});

test('backpack disables Treads, then restores stats and active use after six seconds', () => {
  const { game, state, hero, courier, move, buy } = setup();
  buy('power_treads');
  const treads = hero.inventory[0];
  assert.equal(hero.maxHp, 820);
  assert.ok(move('inventory', 0, 'backpack', 0));
  assert.equal(hero.backpack[0], treads);
  assert.equal(hero.maxHp, 600);
  assert.equal(hero.moveSpeed, 305);
  assert.equal(game.useItem(hero.id, 0), false);
  const point = laneToWorld(-295);
  Object.assign(hero, point);
  game.issueStopCommand();
  assert.ok(move('backpack', 0, 'inventory', 0));
  assert.equal(treads.backpackCooldown, 6);
  assert.equal(game.useItem(hero.id, 0), false);
  game.update(5.99);
  assert.ok(treads.backpackCooldown > 0);
  assert.equal(hero.maxHp, 600);
  assert.equal(game.useItem(hero.id, 0), false);
  game.update(.01);
  assert.equal(treads.backpackCooldown, 0);
  assert.equal(hero.maxHp, 820);
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(treads.treadAttr, 'int');

  assert.ok(move('inventory', 0, 'backpack', 2));
  Object.assign(hero, { x: courier.base.x, y: courier.base.y });
  game.issueStopCommand();
  assert.ok(move('backpack', 2, 'inventory', 5));
  assert.equal(treads.backpackCooldown, 0);
  assert.equal(hero.maxMana, 400);
  assert.ok(game.useItem(hero.id, 5));
  assert.equal(treads.treadAttr, 'agi');
});

test('ordinary item cooldowns tick at half speed in the backpack and full speed after a swap', () => {
  const { game, state, hero, place, move, buy } = setup();
  buy('magic_stick');
  buy('iron_branch');
  const stick = hero.inventory[0];
  stick.charges = 1;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(stick.cooldown, 13);
  assert.ok(move('inventory', 0, 'backpack', 0));
  place(laneToWorld(-295));
  game.update(4);
  assert.ok(Math.abs(stick.cooldown - 11) < 1e-8);
  assert.ok(move('backpack', 0, 'inventory', 1));
  assert.equal(hero.backpack[0].id, 'iron_branch');
  assert.equal(hero.maxHp, 600);
  game.update(2);
  assert.ok(Math.abs(stick.cooldown - 9) < 1e-8);
  assert.ok(Math.abs(stick.backpackCooldown - 4) < 1e-8);
});

test('full inventories receive overflow in the backpack and use its components for Quickbuy', () => {
  const { game, state, hero, courier, place, buy } = setup();
  for (let i = 0; i < 6; i++) buy('iron_branch');
  buy('boots');
  assert.equal(hero.backpack[0].id, 'boots');
  assert.equal(hero.moveSpeed, 305);
  assert.equal(getItemPrice(hero, 'power_treads', state), 900);
  assert.ok(game.pinQuickbuy('power_treads'));
  assert.ok(game.buyQuickbuy());
  assert.equal(hero.backpack[0].id, 'power_treads');
  assert.equal(hero.backpack[0].treadAttr, 'str');

  place(laneToWorld(-295));
  for (const id of ['circlet', 'slippers', 'recipe_wraith_band']) buy(id);
  assert.ok(game.commandCourierDeliver('radiant'));
  Object.assign(courier, { x: hero.x, y: hero.y });
  game.update(.01);
  assert.equal(hero.backpack[1].id, 'wraith_band');
  assert.equal(hero.attackDamage, 58);
  assert.equal(hero.inventory.filter(Boolean).length, 6);
  assert.deepEqual(courier.cargo, []);
});

test('moving an explicit recipe from stash can use a live backpack component without duplicating it', () => {
  const { state, hero, place, move, buy } = setup();
  buy('magic_stick');
  hero.inventory[0].charges = 8;
  assert.ok(move('inventory', 0, 'backpack', 0));
  place(laneToWorld(-295));
  for (const id of ['iron_branch', 'iron_branch', 'recipe_magic_wand']) buy(id);
  assert.equal(hero.stash[2].id, 'recipe_magic_wand');
  place(state.map.bases[0]);
  assert.ok(move('stash', 0, 'backpack', 1));
  assert.ok(move('stash', 1, 'backpack', 2));
  assert.ok(move('stash', 2, 'inventory', 0));
  assert.equal(hero.stash[0], null);
  assert.ok(hero.backpack.every((item) => item === null));
  assert.equal(hero.inventory[0].id, 'magic_wand');
  assert.equal(hero.inventory[0].charges, 8);
  assert.equal(hero.maxHp, 666);
});

test('a courier keeps undeliverable cargo until a slot opens', () => {
  const { game, state, hero, courier, place, buy } = setup();
  for (let i = 0; i < 9; i++) buy('iron_branch');
  place(laneToWorld(-295));
  buy('boots');
  assert.ok(game.commandCourierDeliver('radiant'));
  Object.assign(courier, { x: hero.x, y: hero.y });
  game.update(.01);
  assert.equal(courier.cargo[0].id, 'boots');
  assert.equal(courier.status, 'returning');
  assert.ok(game.sellItem(hero.id, 0, 'backpack'));
  Object.assign(courier, { x: courier.base.x, y: courier.base.y });
  game.update(.01);
  assert.ok(game.commandCourierDeliver('radiant'));
  Object.assign(courier, { x: hero.x, y: hero.y });
  game.update(.01);
  assert.equal(hero.backpack[0].id, 'boots');
  assert.deepEqual(courier.cargo, []);
});

test('manual transfer from stash keeps town portals in their dedicated slot', () => {
  const { state, hero, courier, place, buy, move } = setup();
  place(laneToWorld(-295));
  buy('tp_scroll');
  buy('tp_scroll');
  place(courier.base);
  assert.ok(move('stash', 0, 'inventory', 0));
  assert.equal(hero.stash[0], null);
  assert.equal(hero.inventory[0], null);
  assert.equal(hero.tpSlot.charges, 3);
});

test('Treads preserve move, attack, ability and TP orders through the attribute switch', () => {
  const { game, hero, state, place, buy } = setup('sandbox');
  buy('power_treads');
  place(laneToWorld(-295));
  const moveTarget = laneToWorld(-400);
  game.issueMoveCommand(moveTarget.x, moveTarget.y);
  const path = hero.pathDestination;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.pathDestination, path);

  const enemy = state.entities.direHero;
  Object.assign(enemy, laneToWorld(-200));
  game.issueAttackCommand(enemy.id);
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.attackTargetId, enemy.id);

  assert.ok(game.levelUpAbility(hero.id, 'raze'));
  assert.ok(game.castAbility(hero.id, 'Q'));
  const cast = hero.casting;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.casting, cast);
  game.issueStopCommand();
  assert.ok(game.issueTpToFountain());
  const channel = hero.tpChannel;
  const manaRatio = hero.mana / hero.maxMana;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.tpChannel, channel);
  assert.equal(hero.maxMana, 400);
  assert.equal(hero.mana / hero.maxMana, manaRatio);
});
