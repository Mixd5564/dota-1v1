import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_THINK_INTERVALS, LEVEL_THRESHOLDS } from '../src/engine/config.js';
import { createLaneMatch } from './laneMatch.js';
import { getItemPrice } from '../src/engine/items.js';
import { getElevation, laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { isEntityVisible } from '../src/engine/vision.js';
import { createInputHandler } from '../src/input/inputHandler.js';
import { Camera } from './inputCamera.js';
import { createMinimap } from '../src/ui/minimap.js';

function setup(options) {
  const engine = createLaneMatch({ botEnabled: false, random: () => 0.9, ...options });
  engine.state.nextWaveAt = Infinity;
  return engine;
}

function place(engine, hero, point) {
  Object.assign(hero, { x: point.x, y: point.y });
  engine.issueStopCommand(hero.id);
}

function shoot(state, attacker, target, damage = 10000) {
  state.projectiles.push({ ...target, attackerId: attacker.id, targetId: target.id, speed: 850, damage });
}

test('an away purchase is delivered at flying speed, assembles Treads and stacks TP on a full inventory', () => {
  const engine = setup();
  const { state } = engine;
  const { hero, couriers: { radiant: courier } } = state;
  const mid = laneToWorld(-295);
  place(engine, hero, courier.base);
  hero.gold = 4000;
  assert.equal(engine.buyItem(hero.id, 'boots'), true);
  for (let i = 0; i < 5; i++) assert.equal(engine.buyItem(hero.id, 'iron_branch'), true);
  assert.equal(engine.buyItem(hero.id, 'tp_scroll'), true);
  assert.equal(hero.tpSlot.charges, 2);
  place(engine, hero, mid);
  assert.equal(getItemPrice(hero, 'power_treads', state), 900);
  assert.equal(engine.buyItem(hero.id, 'power_treads'), true);
  assert.equal(hero.inventory[0].id, 'boots');
  assert.equal(hero.stash[0].id, 'power_treads');
  assert.ok(engine.buyItem(hero.id, 'tp_scroll'));
  assert.ok(engine.buyItem(hero.id, 'tp_scroll'));
  assert.equal(hero.stash[1].charges, 2);
  assert.equal(engine.commandCourierDeliver('radiant'), true);
  assert.equal(courier.status, 'delivering');
  assert.equal(hero.stash.filter(Boolean).length, 0);
  assert.ok(engine.consumeSoundEvents().some(({ id }) => id === 'courier_deliver'));
  engine.update(1);
  assert.ok(Math.abs(distanceBetween(courier.base, courier) - 209) < 1e-7);
  engine.update(14);
  assert.equal(hero.inventory[0].id, 'power_treads');
  assert.equal(hero.tpSlot.charges, 4);
  assert.equal(courier.status, 'returning');
  assert.deepEqual(courier.cargo, []);
  assert.ok(engine.buyItem(hero.id, 'tango'));
  assert.equal(engine.commandCourierDeliver('radiant'), true);
  engine.update(14.5);
  assert.equal(courier.status, 'delivering');
  assert.equal(courier.cargo[0].id, 'tango');
  engine.update(31);
  assert.equal(courier.status, 'idle_base');
  assert.deepEqual(courier.cargo, []);
  assert.equal(hero.backpack[0].id, 'tango');
});

test('mixed Wand recipe keeps charges from a live Stick and stash supports full and half refunds', () => {
  const engine = setup();
  const { state: { hero, couriers: { radiant: courier } } } = engine;
  hero.gold = 3000;
  place(engine, hero, courier.base);
  engine.buyItem(hero.id, 'magic_stick');
  place(engine, hero, laneToWorld(-295));
  engine.buyItem(hero.id, 'iron_branch');
  engine.buyItem(hero.id, 'iron_branch');
  assert.equal(getItemPrice(hero, 'recipe_magic_wand', engine.state), 150);
  assert.ok(engine.buyItem(hero.id, 'recipe_magic_wand'));
  hero.inventory[0].charges = 8;
  engine.commandCourierDeliver('radiant');
  engine.update(15);
  assert.equal(hero.inventory[0].id, 'magic_wand');
  assert.equal(hero.inventory[0].charges, 8);
  engine.buyItem(hero.id, 'boots');
  let gold = hero.gold;
  assert.equal(engine.sellItem(hero.id, 0, true), false);
  place(engine, hero, courier.base);
  assert.ok(engine.sellItem(hero.id, 0, true));
  assert.equal(hero.gold, gold + 500);
  place(engine, hero, laneToWorld(-295));
  engine.buyItem(hero.id, 'boots');
  engine.update(11);
  place(engine, hero, courier.base);
  gold = hero.gold;
  assert.ok(engine.sellItem(hero.id, 0, true));
  assert.ok(Math.abs(hero.gold - gold - 250) < 1e-8);
});

test('courier death pays 50 gold, hides the courier and preserves cargo for the 60-second respawn', () => {
  const engine = setup();
  const { state } = engine;
  const courier = state.couriers.dire;
  const hero = state.entities.direHero;
  assert.equal(isEntityVisible(state, 'radiant', courier), false);
  engine.buyItem(hero.id, 'boots');
  engine.commandCourierDeliver('dire');
  Object.assign(courier, laneToWorld(35));
  assert.equal(isEntityVisible(state, 'radiant', courier), true);
  const gold = state.hero.gold;
  shoot(state, state.hero, courier);
  engine.update(1 / 120);
  assert.equal(courier.alive, false);
  assert.equal(courier.status, 'dead');
  assert.equal(courier.respawnTimer, 60);
  assert.equal(state.hero.gold, gold + 50 + 1.5 / 120);
  assert.equal(courier.cargo[0].id, 'boots');
  engine.update(59.99);
  assert.equal(courier.alive, false);
  engine.update(0.01);
  assert.equal(courier.status, 'idle_base');
  assert.equal(courier.hp, 100);
  assert.equal(distanceBetween(courier, courier.base), 0);
  assert.equal(courier.cargo[0].id, 'boots');
  assert.ok(engine.commandCourierDeliver('dire'));
});

test('TP consumes 75 mana and a scroll, ignores move orders and lands 140 px on the clicked side of T1', () => {
  const engine = setup();
  const { state } = engine;
  const { hero, entities: { radiantT1: tower } } = state;
  const origin = { x: hero.x, y: hero.y };
  const click = { x: tower.x, y: tower.y + 60 };
  hero.manaRegen = 0;
  engine.issueMoveCommand(1100, 1100);
  assert.equal(engine.issueTpCommand(click.x, click.y), true);
  assert.equal(hero.mana, hero.maxMana - 75);
  assert.equal(hero.tpSlot.charges, 0);
  assert.equal(hero.waypoints.length, 0);
  engine.issueMoveCommand(1000, 1000);
  engine.issueAttackCommand(state.entities.direT1.id);
  engine.update(2.99);
  assert.equal(distanceBetween(hero, origin), 0);
  assert.ok(hero.tpChannel);
  engine.update(0.01);
  assert.equal(hero.tpChannel, null);
  assert.equal(hero.attackTargetId, null);
  assert.ok(Math.abs(hero.tpSlot.cooldown - 77) < 1e-7);
  assert.ok(distanceBetween(hero, { x: tower.x, y: tower.y + 140 }) < 1e-7);
  assert.deepEqual(engine.consumeSoundEvents().map(({ id }) => id), ['tp_channel', 'tp_start', 'tp_complete']);
});

test('Stop and death consume TP, and a destroyed T1 is excluded from targeting', () => {
  const engine = setup({ mode: 'sandbox' });
  const { state: { hero, entities } } = engine;
  const tower = entities.radiantT1;
  tower.alive = false;
  assert.ok(engine.issueTpCommand(tower.x, tower.y));
  assert.ok(distanceBetween(hero.tpChannel.destination, entities.radiantT2) < 80);
  engine.issueStopCommand();
  assert.equal(hero.tpChannel, null);
  assert.equal(hero.tpSlot.cooldown, 80);
  assert.equal(hero.tpSlot.charges, 0);
  assert.equal(hero.mana, hero.maxMana - 75);
  hero.tpSlot.charges++;
  engine.sandboxRefresh();
  assert.ok(engine.issueTpToFountain());
  shoot(engine.state, entities.direHero, hero);
  engine.update(1 / 120);
  assert.equal(hero.tpChannel, null);
  assert.equal(hero.tpSlot.charges, 0);
  assert.ok(Math.abs(hero.tpSlot.cooldown - (80 - 1 / 120)) < 1e-7);
});

test('the T bind double press starts fountain TP and the minimap can select or cancel TP targeting', () => {
  class Surface extends EventTarget {
    style = {};
    getContext() { return {}; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 2400, height: 2400 }; }
    ownerDocument = { createElement: () => new Surface() };
  }
  const engine = setup();
  const canvas = new Surface();
  const surface = new Surface();
  const events = new EventTarget();
  const camera = new Camera();
  let clock = 0;
  const input = createInputHandler(canvas, engine, camera, null, { events, now: () => clock });
  createMinimap(surface, camera, input, null, () => false);
  const press = (code) => events.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }));
  const click = (button, { x, y }) => surface.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }),
    { button, clientX: x, clientY: y }));

  input.activateTp();
  assert.equal(input.tpMode, true);
  click(2, engine.state.entities.radiantT1);
  assert.equal(input.tpMode, false);
  assert.equal(engine.state.hero.tpChannel, null);
  press('KeyT');
  clock += 351;
  press('KeyT');
  assert.equal(engine.state.hero.tpChannel, null);
  clock += 350;
  press('KeyT');
  const { base } = engine.state.couriers.radiant;
  assert.deepEqual(engine.state.hero.tpChannel.destination, { x: base.x, y: base.y });
  engine.update(3);
  assert.equal(distanceBetween(engine.state.hero, base), 0);
  engine.resetMatch();
  input.activateTp();
  const tower = engine.state.entities.radiantT1;
  click(0, tower);
  assert.equal(input.tpMode, false);
  assert.ok(Math.abs(distanceBetween(engine.state.hero.tpChannel.destination, tower) - 140) < 1e-7);
});

test('sandbox commands are gated, respect max level and keep WTF scoped to Radiant', () => {
  const engine = setup();
  assert.equal(engine.state.mode, 'duel');
  assert.equal(engine.state.botDifficulty, 'medium');
  assert.equal(engine.sandboxAddGold(1000), false);
  assert.equal(engine.state.hero.gold, 600);
  engine.startNewMatch({ mode: 'sandbox', botDifficulty: 'hard' });
  const { hero, sandbox, entities: { direHero: bot } } = engine.state;
  engine.sandboxAddLevel();
  assert.equal(hero.level, 2);
  assert.equal(hero.xp, LEVEL_THRESHOLDS[1]);
  for (let i = 0; i < 30; i++) engine.sandboxAddLevel();
  assert.equal(hero.level, 30);
  assert.equal(hero.xp, LEVEL_THRESHOLDS[29]);
  engine.sandboxAddGold(1000);
  assert.equal(hero.gold, 1600);
  engine.sandboxMaxSouls();
  assert.equal(hero.souls, 20);
  assert.equal(engine.sandboxSpawnRune(), false);
  assert.ok(engine.sandboxSkipPrematch());
  engine.sandboxSpawnRune();
  assert.equal(engine.state.runes.filter(Boolean).length, 1);

  hero.gold = 3000;
  engine.buyItem(hero.id, 'blink_dagger');
  hero.hp = 5;
  hero.mana = 0;
  hero.inventory[0].cooldown = 4;
  hero.tpSlot.cooldown = 60;
  hero.abilityCooldowns.Q = 5;
  engine.sandboxRefresh();
  assert.equal(hero.hp, hero.maxHp);
  assert.equal(hero.mana, hero.maxMana);
  assert.equal(hero.inventory[0].cooldown, 0);
  assert.equal(hero.tpSlot.cooldown, 0);
  assert.equal(hero.abilityCooldowns.Q, 0);
  place(engine, hero, laneToWorld(-550));
  hero.mana = hero.manaRegen = 0;
  bot.mana = bot.manaRegen = 0;
  engine.levelUpAbility(hero.id, 'raze');
  engine.levelUpAbility(bot.id, 'raze');
  assert.equal(engine.sandboxToggleWtf(), true);
  assert.equal(sandbox.wtfMode, true);
  assert.ok(engine.issueBlinkCommand(0, hero.x + 40, hero.y));
  assert.equal(hero.inventory[0].cooldown, 0);
  assert.equal(engine.castAbility(bot.id, 'Q'), false);
  for (let i = 0; i < 2; i++) {
    assert.ok(engine.castAbility(hero.id, 'Q'));
    engine.update(0.55);
    assert.equal(hero.abilityCooldowns.Q, 0);
    assert.equal(hero.mana, 0);
  }
  assert.ok(engine.issueTpToFountain());
  engine.issueStopCommand();
  assert.equal(hero.tpSlot.charges, 1);
  assert.equal(hero.mana, 0);
  assert.equal(hero.tpSlot.cooldown, 0);
});

test('sandbox continues after two actual kills and a lost T1; bot can respawn at mid and freeze', () => {
  const engine = setup({ mode: 'sandbox', botEnabled: true });
  const { state } = engine;
  const { hero, entities: { direHero: bot, direT1 } } = state;
  engine.sandboxToggleFreezeBot();
  for (let i = 0; i < 2; i++) {
    shoot(state, hero, bot);
    engine.update(1 / 120);
    assert.equal(bot.respawnTimer, 3);
    engine.update(2.99);
    assert.equal(bot.alive, false);
    engine.update(0.01);
    assert.equal(bot.alive, true);
  }
  shoot(state, hero, direT1);
  engine.update(1 / 120);
  assert.equal(direT1.alive, false);
  assert.equal(state.score.radiant, 2);
  assert.equal(state.matchResult, null);
  engine.sandboxRespawnBot();
  assert.equal(distanceBetween(bot, laneToWorld(0)), 0);
  engine.update(1);
  assert.equal(distanceBetween(bot, laneToWorld(0)), 0);
  assert.equal(bot.hp, bot.maxHp);
  assert.equal(bot.mana, bot.maxMana);
  engine.sandboxToggleFreezeBot();
  engine.update(1);
  assert.ok(distanceBetween(bot, laneToWorld(0)) > 20);
});

test('Dire thinks at each selected interval, auto-delivers and only hard plants a high-ground ward', () => {
  for (const botDifficulty of ['easy', 'medium', 'hard']) {
    const engine = setup({ botEnabled: true, botDifficulty });
    const { state } = engine;
    const bot = state.entities.direHero;
    const courier = state.couriers.dire;
    assert.equal(state.botDifficulty, botDifficulty);
    engine.update(0.005);
    assert.equal(courier.status, 'delivering');
    assert.equal(courier.cargo[0].id, 'tango');
    assert.equal(bot.inventory[0], null);
    Object.assign(bot, { level: 3, skillPoints: 1 });
    engine.update(BOT_THINK_INTERVALS[botDifficulty] - 0.01);
    assert.equal(bot.abilities.raze, 1);
    engine.update(0.02);
    assert.equal(bot.abilities.raze, 2);
    engine.update(17);
    assert.equal(bot.inventory[0].id, 'tango');
    const ward = state.wards.find(({ team }) => team === 'dire');
    assert.equal(Boolean(ward), botDifficulty === 'hard');
    if (ward) assert.equal(getElevation(ward.x, ward.y), 1);
  }
});

test('hard anticipates an incoming last hit and easy stays in lane when runes spawn', () => {
  for (const botDifficulty of ['easy', 'medium', 'hard']) {
    const engine = setup({ botEnabled: true, botDifficulty });
    const { state } = engine;
    const bot = state.entities.direHero;
    state.nextWaveAt = 0;
    engine.update(0.005);
    const creep = state.creeps[1];
    const point = laneToWorld(100);
    state.entities.direT1.attackRange = 0;
    state.creeps = [creep];
    state.units = state.units.filter((unit) => unit.type !== 'creep' || unit === creep);
    Object.assign(creep, point, { hp: 100, destination: point });
    place(engine, state.hero, laneToWorld(-1100));
    place(engine, bot, laneToWorld(240));
    bot.mana = bot.manaRegen = 0;
    state.projectiles.push({
      ...laneToWorld(27), targetId: creep.id, attackerId: state.entities.direT1.id, speed: 115, damage: 75,
    });
    engine.update(BOT_THINK_INTERVALS[botDifficulty]);
    assert.equal(creep.hp, 100, 'the incoming shot has not landed');
    assert.equal(bot.attackTargetId, botDifficulty === 'easy' ? null : creep.id);

    engine.resetMatch();
    state.nextWaveAt = Infinity;
    state.matchTime = 119.99;
    place(engine, state.entities.direHero, laneToWorld(0, -740));
    engine.update(0.5);
    assert.equal(Boolean(state.entities.direHero.runeTargetId), botDifficulty !== 'easy');
  }
});
