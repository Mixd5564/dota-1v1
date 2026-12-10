import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { AGHANIM } from '../src/engine/config.js';
import { getAbilityStats } from '../src/engine/abilities.js';
import { getAvailableItems, getSellPrice, ITEMS } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';
import { TREE_RESPAWN, updateTrees } from '../src/engine/trees.js';
import { isEntityVisible } from '../src/engine/vision.js';
import { WARD_LIFETIME, updateWards } from '../src/engine/wards.js';
import { applyCommand } from '../server/commands.js';
import { createInputHandler } from '../src/input/inputHandler.js';
import { createSettingsStore } from '../src/settings/settingsStore.js';
import { Camera } from './inputCamera.js';

const setup = (options = {}) => {
  const game = createEngine({ mode: 'sandbox', skipPrematch: true, botEnabled: false, ...options });
  if (game.state.mode === 'sandbox') game.sandboxSkipPrematch();
  return game;
};
const backpack = (slot) => ({ storage: 'backpack', slot });
const inventory = (slot) => ({ storage: 'inventory', slot });
const buy = (game, id) => assert.ok(game.buyItem(game.state.hero.id, id), id);
const lane = (unit, along, across) => {
  const { x, y } = laneToWorld(along, across);
  Object.assign(unit, { x, y, targetX: x, targetY: y });
};
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

function hit(game, attacker, target) {
  game.state.projectiles.push({ x: target.x, y: target.y, attackerId: attacker.id, targetId: target.id, damage: 10, speed: 800 });
  game.update(.005);
}

test('Blink can cross a tree but lands outside its trunk and within range', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  Object.assign(hero, laneToWorld(-420));
  const destination = laneToWorld(-600);
  state.trees = [{ ...destination, id: 'landing-tree', radius: 34, alive: true }];
  hero.gold = ITEMS.blink_dagger.cost;
  assert.ok(game.buyItem(hero.id, 'blink_dagger'));
  assert.ok(game.issueBlinkCommand(0, destination.x, destination.y));
  assert.ok(distanceBetween(hero, destination) >= hero.radius + 34 - 1e-8);
  assert.ok(distanceBetween(hero, destination) < 120);
});

test('inventory changes preserve low HP and mana ratios through loss of Scepter', () => {
  const game = setup();
  const { hero } = game.state;
  hero.gold = ITEMS.ultimate_scepter.cost;
  assert.ok(game.buyItem(hero.id, 'ultimate_scepter'));
  hero.hp = hero.maxHp * .02;
  hero.mana = hero.maxMana * .03;
  assert.ok(game.moveItem(hero.id, inventory(0), backpack(0)));
  assert.ok(Math.abs(hero.hp / hero.maxHp - .02) < 1e-10);
  assert.ok(Math.abs(hero.mana / hero.maxMana - .03) < 1e-10);
});

test('TP to a tower destroyed during the channel stops without moving or refunding', () => {
  const game = setup();
  const { hero, entities: { radiantT1 } } = game.state;
  const origin = { x: hero.x, y: hero.y };
  assert.ok(game.issueTpCommand(radiantT1.x, radiantT1.y));
  radiantT1.alive = false;
  game.update(.02);
  assert.equal(hero.tpChannel, null);
  assert.equal(hero.tpSlot.charges, 0);
  assert.equal(distanceBetween(hero, origin), 0);
});

test('every catalog entry is atomic at its price boundary and preserves finite hero stats', () => {
  for (const [id, { cost }] of Object.entries(ITEMS)) {
    const game = setup();
    const { state: { hero } } = game;
    hero.gold = cost - .01;
    assert.equal(game.buyShopItem(hero.id, id), false, id);
    assert.equal(hero.gold, cost - .01, id);
    hero.gold = cost;
    assert.ok(game.buyShopItem(hero.id, id), id);
    assert.equal(hero.gold, 0, id);
    for (const key of ['hp', 'mana', 'maxHp', 'maxMana', 'armor', 'attackDamage', 'attackCooldown', 'moveSpeed', 'magicResistance']) {
      assert.ok(Number.isFinite(hero[key]), `${id} ${key}`);
    }
    if (hero.inventory[0]) {
      assert.equal(hero.inventory[0].id, id);
      assert.ok(game.sellItem(hero.id, 0), id);
      assert.equal(hero.gold, cost, id);
    }
  }
});

test('a shop recipe frees its occupied slot, charges only for missing parts and rejects duplicate server commands', () => {
  const game = setup({ mode: 'multiplayer' });
  const { state: { hero } } = game;
  hero.gold = 10000;
  buy(game, 'magic_stick');
  for (let i = 0; i < 8 + hero.stash.length; i++) buy(game, 'boots');
  const stick = hero.inventory[0];
  stick.charges = 7;
  stick.cooldown = 2;
  const original = hero.gold;
  assert.equal(applyCommand(game, 'radiant', 'buyShopItem', ['cyclone']), false);
  assert.equal(hero.gold, original);
  assert.equal(hero.inventory[0], stick);
  assert.equal(applyCommand(game, 'radiant', 'buyShopItem', ['magic_wand']), true);
  const wand = hero.inventory[0];
  assert.deepEqual([wand.id, wand.charges, wand.cooldown, hero.gold], ['magic_wand', 7, 2, original - 250]);
  assert.equal(game.sellItem(hero.id, 1), true);
  assert.equal(applyCommand(game, 'radiant', 'buyShopItem', ['magic_wand']), false);
  assert.equal(hero.inventory[1], null);
  game.update(.33);
  assert.equal(applyCommand(game, 'radiant', 'buyShopItem', ['magic_wand']), true);
});

test('returning to base combines Quickbuy parts in stash and backpack without another purchase', () => {
  const game = setup({ mode: 'duel' });
  const { state, state: { hero } } = game;
  assert.ok(game.pinQuickbuy('magic_wand'));
  assert.ok(game.buyQuickbuy());
  hero.inventory[0].charges = 9;
  game.moveItem(hero.id, inventory(0), backpack(0));
  lane(hero, -300);
  for (let i = 0; i < 3; i++) assert.ok(game.buyQuickbuy());
  assert.equal(hero.quickbuyTarget, 'magic_wand');
  assert.equal(hero.stash.filter(Boolean).length, 3);
  const gold = hero.gold;
  Object.assign(hero, state.map.bases[0]);
  game.update(.01);
  assert.equal(hero.quickbuyTarget, null);
  assert.deepEqual(getAvailableItems(hero, state).map(({ id, charges }) => [id, charges]), [['magic_wand', 9]]);
  near(hero.gold, gold + .015);
});

test('queued hybrid recipes transfer component reservations and refunds follow the paid share', () => {
  const game = setup({ mode: 'duel' });
  const { state, state: { hero } } = game;
  hero.gold = 10000;
  buy(game, 'staff_of_wizardry');
  buy(game, 'ogre_axe');
  lane(hero, -300);
  assert.ok(game.buyShopItem(hero.id, 'kaya'));
  assert.ok(game.buyShopItem(hero.id, 'sange'));
  assert.ok(game.buyShopItem(hero.id, 'kaya_and_sange'));
  const [order] = hero.stash.filter(Boolean);
  assert.deepEqual(order.components.map(({ id }) => id), ['staff_of_wizardry', 'ogre_axe']);
  const paid = ITEMS.kaya_and_sange.cost - ITEMS.staff_of_wizardry.cost - ITEMS.ogre_axe.cost;
  assert.equal(getSellPrice(order), paid);
  assert.equal(game.sellItem(hero.id, 0), false);
  game.update(10);
  assert.equal(getSellPrice(order), paid / 2);
  assert.ok(game.commandCourierDeliver('radiant'));
  const courier = state.couriers.radiant;
  Object.assign(courier, { x: hero.x, y: hero.y });
  game.update(.02);
  assert.deepEqual(getAvailableItems(hero, state).map(({ id }) => id), ['kaya_and_sange']);
});

test('Bottle, Salve and Clarity survive Rot self-damage, while enemy hero and tower hits break regen', () => {
  const game = setup({ radiantHeroId: 'pudge' });
  const { state, state: { hero } } = game;
  hero.gold = 5000;
  state.nextWaveAt = Infinity;
  lane(hero, -400);
  game.sandboxMaxLevel();
  assert.ok(game.levelUpAbility(hero.id, 'rot'));
  for (const id of ['bottle', 'salve', 'clarity', 'blink_dagger']) buy(game, id);
  for (let i = 0; i < 3; i++) assert.ok(game.useItem(hero.id, i));
  const blink = hero.inventory[3];
  assert.ok(game.castAbility(hero.id, 'W'));
  game.update(.4);
  for (const id of ['bottle', 'salve', 'clarity']) assert.ok(hero.modifiers[id], id);
  assert.equal(blink.cooldown, 0);
  hit(game, state.entities.direHero, hero);
  for (const id of ['bottle', 'salve', 'clarity']) assert.equal(hero.modifiers[id], undefined);
  near(blink.cooldown, 3);
  assert.ok(game.useItem(hero.id, 0));
  hit(game, state.entities.direT1, hero);
  assert.equal(hero.modifiers.bottle, undefined);
  assert.ok(blink.cooldown < 3);
});

test('Bottle handles water, a stored power rune timeout and the fountain with no additional charges lost', () => {
  const game = setup();
  const { state, state: { hero } } = game;
  state.nextWaveAt = Infinity;
  hero.gold = 2000;
  buy(game, 'bottle');
  const bottle = hero.inventory[0];
  const collect = (type) => {
    const rune = { ...state.map.runeSpots[0], id: 'wave3-rune', type };
    Object.assign(hero, { x: rune.x, y: rune.y, targetX: rune.x, targetY: rune.y });
    state.runes[0] = rune;
    game.issueRuneCommand(rune.id);
    assert.equal(state.runes[0], null);
  };
  bottle.charges = 0;
  collect('water');
  assert.equal(bottle.charges, 2);
  collect('haste');
  assert.equal(bottle.storedRune, 'haste');
  assert.ok(bottle.storedRuneTimer > 0);
  bottle.storedRuneTimer = .025;
  game.update(.025);
  assert.equal(bottle.storedRune, null);
  assert.ok(hero.modifiers.haste);
  assert.equal(bottle.charges, 3);
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(bottle.charges, 2);
  Object.assign(hero, state.map.bases[0]);
  game.issueStopCommand();
  game.update(.02);
  assert.equal(bottle.charges, 3);
});

test('Tango respawns a natural tree and Observer and Sentry expire or can be destroyed', () => {
  const game = setup();
  const { state, state: { hero, entities: { direHero: dire } } } = game;
  state.nextWaveAt = Infinity;
  hero.gold = 2000;
  lane(hero, -520);
  lane(dire, -480);
  const tree = { id: 'wave3-tree', ...laneToWorld(-520, 70), radius: 25, alive: true };
  state.trees = [tree];
  for (const id of ['tango', 'observer_ward', 'ward_sentry']) buy(game, id);
  assert.ok(game.issueTangoCommand(0, tree.id));
  assert.equal(hero.inventory[0].charges, 2);
  assert.equal(tree.alive, false);
  updateTrees(state, TREE_RESPAWN);
  assert.equal(tree.alive, true);
  assert.ok(game.issueWardCommand(1, hero.x, hero.y));
  assert.ok(game.issueWardCommand(2, hero.x, hero.y));
  const [observer, sentry] = state.wards;
  assert.equal(observer.expiresAt - state.matchTime, WARD_LIFETIME);
  state.trueSightIds.radiant = [];
  dire.modifiers.invis = { remaining: 5 };
  assert.ok(isEntityVisible(state, hero.team, dire));
  sentry.alive = false;
  updateWards(state);
  assert.equal(state.entities[sentry.id], undefined);
  assert.equal(isEntityVisible(state, hero.team, dire), false);
  state.matchTime = observer.expiresAt;
  updateWards(state);
  assert.equal(state.wards.length, 0);
});

test('enemy Eul cancels TP, lands once and keeps the spent scroll spent', () => {
  const game = setup();
  const { state, state: { hero, entities: { direHero: dire } } } = game;
  hero.gold = ITEMS.cyclone.cost;
  assert.ok(game.buyShopItem(hero.id, 'cyclone'));
  state.nextWaveAt = Infinity;
  lane(hero, -500);
  lane(dire, -470);
  assert.ok(game.issueTpToFountain(dire.id));
  assert.ok(game.issueCycloneCommand(0, dire.id));
  assert.equal(dire.tpChannel, null);
  assert.ok(dire.modifiers.cyclone);
  const origin = { x: dire.x, y: dire.y };
  const hp = dire.hp;
  game.update(ITEMS.cyclone.duration + .02);
  assert.equal(dire.modifiers.cyclone, undefined);
  assert.equal(dire.tpSlot.charges, 0);
  assert.equal(distanceBetween(dire, origin), 0);
  assert.ok(dire.hp < hp);
});

test('Wand ignores invisible spells, item casts and Rot, and consumes up to twenty charges', () => {
  const game = setup({ direHeroId: 'pudge' });
  const { state: { hero, entities: { direHero: dire } } } = game;
  hero.gold = 1000;
  dire.gold = 1000;
  lane(hero, -80);
  lane(dire, -120);
  assert.ok(game.buyShopItem(hero.id, 'magic_wand'));
  assert.ok(game.buyItem(dire.id, 'faerie_fire'));
  dire.abilities.rot = 1;
  dire.abilities.flesh_heap = 1;
  dire.abilities.meat_hook = 1;
  const wand = hero.inventory[0];
  assert.ok(isEntityVisible(game.state, hero.team, dire));
  assert.ok(game.castAbility(dire.id, 'W'));
  assert.ok(game.castAbility(dire.id, 'W'));
  assert.ok(game.useItem(dire.id, 0));
  assert.equal(wand.charges, 0);
  wand.charges = 19;
  assert.ok(game.castAbility(dire.id, 'E'));
  assert.equal(wand.charges, 20);
  game.state.trueSightIds.radiant = [];
  dire.modifiers.invis = { remaining: 5 };
  assert.equal(isEntityVisible(game.state, hero.team, dire), false);
  wand.charges = 19;
  assert.ok(game.issueHookCommand(dire.id, dire.x + 80, dire.y));
  assert.equal(wand.charges, 19);
  hero.hp = 100;
  hero.mana = 1;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(wand.charges, 0);
  near(hero.hp, 385);
  near(hero.mana, 286);
});

test('Scepter upgrades turn off on backpack or sale and restore after the field activation delay', () => {
  for (const radiantHeroId of ['shadow_fiend', 'pudge']) {
    const game = setup({ radiantHeroId });
    const { state: { hero } } = game;
    game.sandboxMaxLevel();
    lane(hero, -520);
    hero.gold = ITEMS[AGHANIM.scepter.id].cost;
    const key = radiantHeroId === 'pudge' ? 'W' : 'R';
    const baseline = getAbilityStats(hero, key);
    buy(game, AGHANIM.scepter.id);
    const withScepter = getAbilityStats(hero, key);
    assert.notDeepEqual(withScepter, baseline);
    assert.ok(game.moveItem(hero.id, inventory(0), backpack(0)));
    assert.deepEqual(getAbilityStats(hero, key), baseline);
    assert.ok(game.moveItem(hero.id, backpack(0), inventory(0)));
    assert.equal(hero.inventory[0].backpackCooldown, 6);
    assert.deepEqual(getAbilityStats(hero, key), baseline);
    game.update(6.01);
    assert.deepEqual(getAbilityStats(hero, key), withScepter);
    assert.ok(game.sellItem(hero.id, 0));
    assert.deepEqual(getAbilityStats(hero, key), baseline);
  }
});

function desktop(game) {
  const settings = createSettingsStore(null);
  const canvas = new EventTarget();
  canvas.style = {};
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0 });
  const events = new EventTarget();
  let time = 0, shop = 0;
  const input = createInputHandler(canvas, game, new Camera(), {
    toggleShop: () => shop++,
    toggleQuickPause: () => assert.fail('focused controls must swallow F9'),
  }, { settings, events, now: () => time });
  const key = (code, key, props = {}, editing = false) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { code, key, ...props });
    if (editing) Object.defineProperty(event, 'target', { value: { closest: () => true } });
    events.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { canvas, events, input, key, settings, elapsed: (ms) => { time += ms; }, shop: () => shop };
}

test('physical EN/RU bindings and custom binds work through focus, modifiers and reconnection', () => {
  const game = setup();
  const { key, shop, events, input } = desktop(game);
  assert.ok(key('KeyB', 'и'));
  assert.ok(key('KeyB', 'b'));
  assert.equal(shop(), 2);
  assert.equal(key('KeyB', 'и', {}, true), false);
  assert.equal(key('F9', 'F9', {}, true), false);
  assert.equal(key('KeyB', 'И', { shiftKey: true }), false);
  assert.equal(key('KeyB', 'и', { ctrlKey: true }), false);
  assert.ok(key('KeyA', 'ф'));
  assert.ok(input.aiming);
  events.dispatchEvent(new Event('blur'));
  assert.equal(input.aiming, false);

  const storage = new Map();
  const localStorage = { getItem: (id) => storage.get(id), setItem: (id, value) => storage.set(id, value) };
  const settings = createSettingsStore(localStorage);
  settings.setBind('item0', 'KeyF');
  assert.equal(settings.setBind('toggleShop', 'KeyF'), 'item0');
  assert.equal(createSettingsStore(localStorage).getSettings().binds.item0, null);
  assert.equal(createSettingsStore(localStorage).getSettings().binds.toggleShop, 'KeyF');
});

test('aim replacement, quickcast settings, Escape and right click never dispatch stale orders', () => {
  const game = setup({ radiantHeroId: 'pudge' });
  const { state: { hero } } = game;
  game.sandboxMaxLevel();
  assert.ok(game.levelUpAbility(hero.id, 'meat_hook'));
  hero.gold = 5000;
  lane(hero, -280);
  buy(game, 'blink_dagger');
  const { key, canvas, input, settings } = desktop(game);
  key('KeyQ', 'й');
  assert.equal(input.abilityAim, 'Q');
  key('KeyT', 'е');
  assert.equal(input.abilityAim, null);
  assert.ok(input.tpMode);
  key('Space', ' ');
  assert.ok(input.blinkMode);
  const pos = { x: hero.targetX, y: hero.targetY };
  canvas.dispatchEvent(Object.assign(new Event('mousedown', { cancelable: true }),
    { button: 2, clientX: hero.x + 160, clientY: hero.y + 100 }));
  assert.equal(input.aiming, false);
  assert.ok(hero.targetX === pos.x && hero.targetY === pos.y);
  key('KeyQ', 'й');
  settings.setOption('quickcastHook', true);
  assert.equal(input.aiming, false);
  assert.equal(canvas.style.cursor, '');
  key('KeyQ', 'q');
  assert.ok(game.state.hooks.length);
  assert.equal(input.aiming, false);
  key('KeyT', 't');
  key('Escape', 'Escape');
  assert.equal(hero.tpSlot.charges, 1);
});

test('a quick double press consumes a single Salve or Clarity and Alt self-casts Eul and TP', () => {
  const game = setup();
  const { state: { hero } } = game;
  lane(hero, -500);
  hero.gold = 5000;
  for (const id of ['salve', 'salve', 'clarity', 'clarity']) buy(game, id);
  assert.ok(game.buyShopItem(hero.id, 'cyclone'));
  const { key, elapsed, input } = desktop(game);
  hero.hp = 200;
  hero.mana = 250;
  key('Space', ' ');
  key('Space', ' ');
  key('Digit2', '2', { altKey: true });
  key('Digit2', '2', { altKey: true });
  assert.deepEqual(hero.inventory.slice(0, 2).map(({ charges }) => charges), [1, 1]);
  key('Digit3', '3', { altKey: true });
  assert.ok(hero.modifiers.cyclone?.self);
  assert.equal(input.aiming, false);
  game.update(2.6);
  elapsed(1000);
  key('KeyT', 'е', { altKey: true });
  assert.equal(hero.tpChannel.targetId, 'radiantFountain');
  assert.equal(hero.tpSlot.charges, 0);
});
