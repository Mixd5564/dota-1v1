import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { fogFilter } from '../server/fogFilter.js';
import { createEngine } from '../src/engine/engine.js';
import { getSellPrice, ITEMS } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';

const TICK = 1 / 120;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, `${a} != ${b}`);

function setup(mode = 'sandbox') {
  const game = createEngine({ mode, botEnabled: false, skipPrematch: true, random: () => .9 });
  if (mode === 'sandbox') game.sandboxSkipPrematch();
  const state = game.state;
  const { hero, entities: { direHero: foe } } = state;
  state.units = [hero, foe, ...Object.values(state.couriers)];
  state.creeps = [];
  state.trees = [];
  state.nextWaveAt = Infinity;
  for (const [unit, across] of [[hero, -30], [foe, 40]]) {
    Object.assign(unit, laneToWorld(0, across), { gold: 10000, hpRegen: 0 });
    game.issueStopCommand(unit.id);
  }
  const buy = (id, unit = hero) => assert.ok(game.buyItem(unit.id, id));
  return { game, state, hero, foe, buy };
}

function place(game, hero, point) {
  Object.assign(hero, { x: point.x, y: point.y });
  game.issueStopCommand(hero.id);
}

function physicalHit(game, source, target, damage = 90) {
  game.state.projectiles.push({ x: target.x, y: target.y, attackerId: source.id, targetId: target.id, damage, speed: 800 });
  game.update(TICK);
}

test('a fresh item refunds its exact cost, paused time is free, and the tenth second ends the offer', () => {
  const { game, hero, buy } = setup();
  buy('boots');
  assert.equal(hero.inventory[0].fullSellTimer, 10);
  game.update(2.25);
  near(hero.inventory[0].fullSellTimer, 7.75);
  game.setPaused(true);
  game.update(20);
  near(hero.inventory[0].fullSellTimer, 7.75);
  game.setPaused(false);
  const gold = hero.gold;
  assert.ok(game.sellItem(hero.id, 0));
  assert.equal(hero.gold - gold, 500);
  buy('boots');
  game.update(10);
  assert.equal(hero.inventory[0].fullSellTimer, 0);
  const before = hero.gold;
  assert.ok(game.sellItem(hero.id, 0));
  assert.equal(hero.gold - before, 250);
});

function inventoryFixture(state, hero) {
  const courier = state.couriers[hero.team];
  const items = ['boots', 'iron_branch', 'circlet', 'mantle'].map((id) => ({ id, fullSellTimer: 10, cooldown: 0 }));
  [hero.inventory[0], hero.backpack[0], hero.stash[0], courier.cargo[0]] = items;
  return items;
}

for (const kind of ['creep', 'tower', 'hero attack', 'Shadowraze', 'Blood Grenade', 'Cyclone landing']) {
  test(`${kind} immediately cancels the offer in slots, stash, and courier cargo`, () => {
    const { game, state, hero, foe } = setup();
    const items = inventoryFixture(state, hero);
    if (kind === 'Shadowraze') {
      foe.angle = Math.atan2(hero.y - foe.y, hero.x - foe.x);
      assert.ok(game.levelUpAbility(foe.id, 'raze'));
      assert.ok(game.castAbility(foe.id, 'Q'));
      game.update(.58);
    } else if (kind === 'Blood Grenade') {
      foe.inventory[0] = { id: 'blood_grenade', charges: 1, cooldown: 0 };
      assert.ok(game.issueGrenadeCommand(0, hero.x, hero.y, foe.id));
      game.update(.11);
    } else if (kind === 'Cyclone landing') {
      foe.inventory[0] = { id: 'cyclone', cooldown: 0 };
      assert.ok(game.issueCycloneCommand(0, hero.id, foe.id));
      game.update(2.49);
      assert.ok(items.every((item) => item.fullSellTimer > 0));
      game.update(.02);
    } else {
      const source = kind === 'hero attack' ? foe : kind === 'tower' ? state.entities.direT1
        : { id: 'test-creep', type: 'creep', team: 'dire' };
      state.entities[source.id] = source;
      physicalHit(game, source, hero);
    }
    assert.ok(hero.hp < hero.maxHp);
    assert.deepEqual(items.map((item) => item.fullSellTimer), [0, 0, 0, 0]);
    const gold = hero.gold;
    assert.ok(game.sellItem(hero.id, 0));
    assert.equal(hero.gold - gold, 250);
  });
}

test('a blocked or zero-damage hit does not cancel full-price sale on any item', () => {
  const { game, state, hero, foe } = setup();
  const items = inventoryFixture(state, hero);
  hero.modifiers.cyclone = { remaining: 2.5, duration: 2.5, attackerId: hero.id };
  physicalHit(game, foe, hero);
  assert.equal(hero.hp, hero.maxHp);
  delete hero.modifiers.cyclone;
  physicalHit(game, foe, hero, 0);
  items.forEach((item) => near(item.fullSellTimer, 10 - 2 * TICK));
  assert.equal(getSellPrice(items[0]), 500);
});

test('consumables, toggles, and a successful targeted cast cancel their own offer', () => {
  const { game, hero, buy } = setup();
  buy('enchanted_mango');
  buy('enchanted_mango');
  buy('power_treads');
  buy('blink_dagger');
  assert.ok(hero.inventory.slice(0, 3).every((item) => item.fullSellTimer === 10));
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.inventory[0].charges, 1);
  assert.equal(hero.inventory[0].fullSellTimer, 0);
  assert.ok(game.useItem(hero.id, 1));
  assert.equal(hero.inventory[1].fullSellTimer, 0);
  assert.equal(game.useItem(hero.id, 2), 'blinkPlacement');
  assert.equal(hero.inventory[2].fullSellTimer, 10);
  const point = laneToWorld(0, 55);
  assert.ok(game.issueBlinkCommand(2, point.x, point.y));
  assert.equal(hero.inventory[2].fullSellTimer, 0);
});

test('new scrolls and stack purchases inherit the oldest part without refreshing it', () => {
  const { game, hero, buy } = setup();
  buy('circlet');
  buy('tango');
  game.update(10);
  buy('slippers');
  buy('recipe_wraith_band');
  buy('tango');
  assert.equal(hero.inventory[0].id, 'wraith_band');
  assert.equal(hero.inventory[0].fullSellTimer, 0);
  assert.equal(getSellPrice(hero.inventory[0]), 252.5);
  assert.equal(hero.inventory[1].charges, 6);
  assert.equal(hero.inventory[1].fullSellTimer, 0);
  assert.equal(getSellPrice(hero.inventory[1]), 90);
  buy('gauntlets');
  game.update(2);
  buy('circlet');
  buy('recipe_bracer');
  const bracer = hero.inventory.find((item) => item?.id === 'bracer');
  near(bracer.fullSellTimer, 8);
  assert.equal(getSellPrice(bracer), ITEMS.bracer.cost);
});

for (const side of ['radiant', 'dire']) {
  test(`${side} receives authoritative sale timers across storage and damage in multiplayer`, () => {
    const { game, state } = setup('multiplayer');
    const enemy = side === 'radiant' ? 'dire' : 'radiant';
    const hero = state.entities[side + 'Hero'];
    const courier = state.couriers[side];
    place(game, hero, courier.base);
    assert.ok(applyCommand(game, side, 'buyItem', ['iron_branch']));
    assert.ok(applyCommand(game, side, 'buyItem', ['boots']));
    assert.ok(applyCommand(game, side, 'moveItem', [{ storage: 'inventory', slot: 1 }, { storage: 'backpack', slot: 0 }]));
    place(game, hero, laneToWorld(0));
    place(game, state.entities[enemy + 'Hero'], laneToWorld(0, 35));
    assert.ok(applyCommand(game, side, 'buyItem', ['mantle']));
    assert.ok(applyCommand(game, side, 'commandCourierDeliver', []));
    assert.ok(applyCommand(game, side, 'buyItem', ['circlet']));
    const view = (team, id) => fogFilter(state, team).entities.find((entity) => entity.id === id);
    const current = () => {
      const own = view(side, hero.id);
      return [own.inventory[0], own.backpack[0], own.stash[0], view(side, courier.id).cargo[0]];
    };
    assert.ok(current().every((item) => item.fullSellTimer === 10));
    assert.equal(view(enemy, hero.id).inventory[0].fullSellTimer, undefined);
    game.update(.25);
    current().forEach((item) => near(item.fullSellTimer, 9.75));
    physicalHit(game, state.entities[enemy + 'Hero'], hero);
    assert.ok(current().every((item) => item.fullSellTimer === 0));
    const gold = hero.gold;
    assert.equal(applyCommand(game, side, 'sellItem', [0, 'stash']), false);
    place(game, hero, courier.base);
    assert.ok(applyCommand(game, side, 'sellItem', [0, 'stash']));
    assert.equal(hero.gold - gold, ITEMS.circlet.cost / 2);
  });
}
