import assert from 'node:assert/strict';
import test from 'node:test';
import { BLINK_OVERSHOOT_RANGE } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { getItemPrice } from '../src/engine/items.js';
import { getElevation, isWardPointWalkable, laneToWorld, worldToLane } from '../src/engine/map.js';

function setup(botEnabled = false) {
  const engine = createEngine({ botEnabled, mode: 'sandbox', random: () => 0.9 });
  engine.state.nextWaveAt = Infinity;
  const { hero, entities: { direHero: dire } } = engine.state;
  hero.gold = 5000;
  return { engine, state: engine.state, hero, dire };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

function cast(game, caster, slot = 'Q') {
  caster.abilityCooldowns[slot] = 0;
  caster.mana = caster.maxMana;
  assert.equal(game.engine.castAbility(caster.id, slot), true);
  game.engine.update(caster.casting.castPoint);
}

function impact(game, attacker, target, damage = 10) {
  game.state.projectiles.push({
    attackerId: attacker.id, targetId: target.id, team: attacker.team,
    x: target.x, y: target.y, damage, speed: 800,
  });
  game.engine.update(0.005);
}

test('Stick charges on completed, visible enemy casts within 660 px and heals HP and mana', () => {
  const game = setup();
  const { engine, hero, dire, state } = game;
  Object.assign(hero, laneToWorld(0));
  engine.issueStopCommand();
  assert.equal(engine.buyItem(hero.id, 'magic_stick'), true);
  const stick = hero.inventory[0];
  assert.equal(stick.charges, 0);
  assert.equal(engine.useItem(hero.id, 0), false);
  engine.levelUpAbility(dire.id, 'raze');
  engine.levelUpAbility(hero.id, 'raze');
  Object.assign(dire, laneToWorld(180));
  cast(game, dire);
  assert.equal(stick.charges, 0);

  Object.assign(dire, laneToWorld(0, 661));
  state.wards.push({ ...laneToWorld(5, 560), type: 'ward', team: 'radiant', expiresAt: 180 });
  cast(game, dire);
  assert.equal(stick.charges, 0);
  Object.assign(dire, laneToWorld(0, 660));
  assert.equal(engine.castAbility(dire.id, 'W'), true);
  engine.update(0.2);
  assert.equal(stick.charges, 0);
  engine.issueStopCommand(dire.id);
  cast(game, dire);
  assert.equal(stick.charges, 1);

  cast(game, hero);
  assert.equal(stick.charges, 1);
  Object.assign(dire, { level: 6, skillPoints: 1 });
  engine.levelUpAbility(dire.id, 'requiem');
  stick.charges = 9;
  cast(game, dire, 'R');
  cast(game, dire);
  assert.equal(stick.charges, 10);
  Object.assign(hero, { hp: 100, mana: 10 });
  assert.equal(engine.useItem(hero.id, 0), true);
  assert.deepEqual([hero.hp, hero.mana, stick.charges, stick.cooldown], [250, 160, 0, 13]);
  assert.ok(engine.consumeSoundEvents().some(({ id }) => id === 'stick_use'));
});

test('full inventories can upgrade Stick and branches to Wand, which takes priority and caps at 20', () => {
  const game = setup();
  const { engine, hero, dire } = game;
  for (const id of ['iron_branch', 'magic_stick', 'iron_branch', 'boots', 'tango', 'iron_branch']) {
    assert.equal(engine.buyItem(hero.id, id), true);
  }
  hero.inventory[1].charges = 7;
  hero.inventory[1].cooldown = 4;
  assert.equal(getItemPrice(hero, 'recipe_magic_wand'), 150);
  hero.gold = 149;
  assert.equal(engine.buyItem(hero.id, 'recipe_magic_wand'), false);
  assert.equal(hero.inventory[1].charges, 7);
  hero.gold = 350;
  assert.equal(engine.buyItem(hero.id, 'recipe_magic_wand'), true);
  assert.equal(hero.gold, 200);
  assert.deepEqual(hero.inventory.map((item) => item?.id),
    [undefined, 'magic_wand', undefined, 'boots', 'tango', 'iron_branch']);
  const wand = hero.inventory[1];
  assert.equal(wand.charges, 7);
  assert.equal(wand.cooldown, 4);
  assert.equal(hero.maxHp, 688);
  assert.equal(hero.maxMana, 328);
  assert.equal(hero.attackDamage, 56);
  near(hero.armor, 2 + 4 / 6);
  engine.buyItem(hero.id, 'magic_stick');
  Object.assign(hero, laneToWorld(0));
  Object.assign(dire, laneToWorld(110));
  engine.issueStopCommand();
  engine.levelUpAbility(dire.id, 'raze');
  wand.charges = 19;
  cast(game, dire);
  cast(game, dire);
  assert.equal(hero.inventory[0].charges, 0);
  assert.equal(wand.charges, 20);
  wand.cooldown = 0;
  Object.assign(hero, { hp: 120, mana: 20 });
  assert.equal(engine.useItem(hero.id, 1), true);
  assert.deepEqual([hero.hp, hero.mana, wand.charges, wand.cooldown], [420, 320, 0, 13]);
});

test('Treads upgrade Boots for 900 and switch stats without changing HP or mana proportions', () => {
  const { engine, hero } = setup();
  engine.buyItem(hero.id, 'boots');
  assert.equal(getItemPrice(hero, 'power_treads'), 900);
  const gold = hero.gold;
  assert.equal(engine.buyItem(hero.id, 'power_treads'), true);
  assert.equal(hero.gold, gold - 900);
  assert.equal(hero.inventory[0].id, 'power_treads');
  engine.buyItem(hero.id, 'boots');
  assert.equal(hero.moveSpeed, 350);
  near(hero.attackCooldown, 180 / 145);
  Object.assign(hero, { hp: 410, mana: 70 });
  const treads = hero.inventory[0];
  assert.deepEqual([treads.treadAttr, hero.maxHp, hero.hp, hero.hpRegen, hero.attackDamage], ['str', 820, 410, 2.5, 52]);
  engine.useItem(hero.id, 0);
  assert.deepEqual([treads.treadAttr, hero.maxHp, hero.hp, hero.maxMana, hero.mana, hero.manaRegen], ['int', 600, 300, 400, 100, 2.5]);
  engine.useItem(hero.id, 0);
  assert.deepEqual([treads.treadAttr, hero.maxMana, hero.mana, hero.attackDamage], ['agi', 280, 70, 62]);
  near(hero.attackCooldown, 180 / 155);
  near(hero.armor, 2 + 10 / 6);
  engine.useItem(hero.id, 0);
  assert.deepEqual([treads.treadAttr, hero.maxHp, hero.hp, hero.mana], ['str', 820, 410, 70]);
  assert.equal(engine.consumeSoundEvents().filter(({ id }) => id === 'treads_toggle').length, 3);
  engine.sellItem(hero.id, 0);
  assert.equal(hero.moveSpeed, 350);
  near(hero.attackCooldown, 1.5);
});

test('Raindrops check raw magic, absorb post-resist damage, enforce cooldown and disappear at zero', () => {
  const game = setup();
  const { engine, hero, dire, state } = game;
  Object.assign(dire, laneToWorld(0));
  Object.assign(hero, laneToWorld(-105), { maxHp: 4000, hp: 3000, hpRegen: 0 });
  engine.issueStopCommand();
  engine.buyItem(hero.id, 'infused_raindrops');
  const drops = hero.inventory[0];
  assert.equal(engine.useItem(hero.id, 0), false);
  assert.equal(hero.manaRegen, 2.8);
  for (const [damage, taken, charges] of [[74, 74 * .734, 6], [90, 0, 5], [100, 100 * .734, 5]]) {
    const hp = hero.hp;
    Object.assign(dire, { casting: { slot: 'Q', remaining: 0.005, angle: dire.angle,
      distance: 105, radius: 80, damage, stackDamage: 0, mana: 0, cooldown: 10 } });
    engine.update(0.005);
    near(hp - hero.hp, taken);
    assert.equal(drops.charges, charges);
  }
  near(drops.cooldown, 6.995);
  for (let i = 0; i < 5; i++) {
    engine.update(7);
    const hp = hero.hp;
    dire.casting = { slot: 'Q', remaining: 0.005, angle: dire.angle,
      distance: 105, radius: 80, damage: 200, stackDamage: 0, mana: 0, cooldown: 10 };
    engine.update(0.005);
    near(hp - hero.hp, 200 * .734 - 120);
  }
  assert.equal(hero.inventory[0], null);
  near(hero.manaRegen, 2);
  assert.equal(engine.consumeSoundEvents().filter(({ id }) => id === 'raindrop_block').length, 6);
  assert.ok(state.itemEffects.some(({ id }) => id === 'raindrop_block'));
});

test('Branch, Wand and Wraith Band apply their attribute-derived resource, armor and attack bonuses', () => {
  for (const [id, str, agi, int, flatArmor] of [
    ['iron_branch', 1, 1, 1, 0], ['magic_wand', 3, 3, 3, 0], ['wraith_band', 2, 5, 2, 1.5],
  ]) {
    const { engine, hero } = setup();
    const parts = id === 'magic_wand' ? ['magic_stick', 'iron_branch', 'iron_branch', 'recipe_magic_wand']
      : id === 'wraith_band' ? ['circlet', 'slippers', 'recipe_wraith_band'] : [id];
    for (const part of parts) assert.ok(engine.buyItem(hero.id, part));
    near(hero.maxHp, 600 + 22 * str);
    near(hero.hpRegen, 1.5 + 0.1 * str);
    near(hero.attackDamage, 52 + agi);
    near(hero.armor, 2 + agi / 6 + flatArmor);
    near(hero.attackCooldown, 180 / (120 + agi + (id === 'wraith_band' ? 5 : 0)));
    near(hero.maxMana, 280 + 12 * int);
    near(hero.manaRegen, 2 + 0.05 * int);
  }
});

test('Blink crosses cliffs, snaps blocked landings, clears orders and applies the overshoot penalty', () => {
  const { engine, state, hero } = setup();
  state.trees = [];
  engine.buyItem(hero.id, 'blink_dagger');
  const item = hero.inventory[0];
  const start = laneToWorld(0, 270);
  const end = laneToWorld(200, 270);
  Object.assign(hero, start);
  engine.issueMoveCommand(1300, 1300);
  assert.ok(hero.waypoints.length);
  assert.equal(engine.useItem(hero.id, 0), 'blinkPlacement');
  assert.equal(engine.issueBlinkCommand(0, end.x, end.y), true);
  assert.deepEqual([hero.x, hero.y], [end.x, end.y]);
  assert.equal(getElevation(hero.x, hero.y), 1);
  assert.equal(hero.waypoints.length, 0);
  assert.equal(hero.pathDestination, null);
  near(hero.angle, -Math.PI / 4);
  assert.equal(item.cooldown, 15);
  assert.equal(state.itemEffects.length, 2);
  assert.equal(engine.issueBlinkCommand(0, start.x, start.y), false);

  item.cooldown = 0;
  engine.levelUpAbility(hero.id, 'raze');
  engine.castAbility(hero.id, 'Q');
  const across = laneToWorld(1200, 270);
  assert.equal(engine.issueBlinkCommand(0, across.x, across.y), true);
  near(Math.hypot(hero.x - end.x, hero.y - end.y), BLINK_OVERSHOOT_RANGE);
  assert.equal(hero.casting, null);

  item.cooldown = 0;
  Object.assign(hero, end);
  const cliff = laneToWorld(132, 270);
  assert.equal(engine.issueBlinkCommand(0, cliff.x, cliff.y), true);
  assert.ok(isWardPointWalkable(hero.x, hero.y));
  assert.ok(Math.abs(worldToLane(hero.x, hero.y).along - 132) >= 22 - 1e-7);
  assert.equal(engine.consumeSoundEvents().filter(({ id }) => id === 'blink').length, 3);
});

test('only positive enemy hero damage locks Blink, without shortening a longer cooldown', () => {
  const game = setup();
  const { engine, state, hero, dire } = game;
  engine.buyItem(hero.id, 'blink_dagger');
  const item = hero.inventory[0];
  impact(game, state.entities.direT1, hero);
  const creep = { id: 'test-creep', type: 'creep', team: 'dire' };
  state.entities[creep.id] = creep;
  impact(game, creep, hero);
  impact(game, dire, hero, 0);
  assert.equal(item.cooldown, 0);
  impact(game, dire, hero);
  assert.equal(item.cooldown, 3);
  assert.equal(engine.useItem(hero.id, 0), false);
  item.cooldown = 10;
  impact(game, dire, hero);
  assert.ok(item.cooldown > 9.9);
});

test('Dire buys Stick and Raindrops after Bottle and Boots when slots open, then uses charged Stick', () => {
  const { engine, dire, state } = setup(true);
  const shop = (id) => {
    for (let frame = 0; frame < 36 && !dire.inventory.some((item) => item?.id === id); frame++) {
      Object.assign(dire, state.couriers.dire.base);
      engine.issueStopCommand(dire.id);
      engine.update(.05);
    }
  };
  dire.gold = 3000;
  engine.update(0.01);
  assert.ok(dire.inventory.some((item) => item?.id === 'bottle'));
  shop('boots');
  assert.ok(dire.inventory.some((item) => item?.id === 'boots'));
  for (const id of ['iron_branch', 'faerie_fire']) engine.sellItem(dire.id, dire.inventory.findIndex((item) => item?.id === id));
  shop('infused_raindrops');
  assert.ok(dire.inventory.some((item) => item?.id === 'infused_raindrops'));
  const stick = dire.inventory.find((item) => item?.id === 'magic_stick');
  stick.charges = 3;
  dire.hp = dire.maxHp * 0.36;
  engine.update(0.2);
  assert.equal(stick.charges, 0);
  assert.ok(stick.cooldown > 12);
});
