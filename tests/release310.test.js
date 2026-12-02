import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { applyCommand } from '../server/commands.js';
import { fogFilter } from '../server/fogFilter.js';
import { magicDamage } from '../src/engine/attributes.js';
import { LEVEL_THRESHOLDS } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { ITEMS, UPGRADE_COMPONENTS } from '../src/engine/items.js';
import { laneToWorld } from '../src/engine/map.js';
import { getMoveSpeed, physicalDamage } from '../src/engine/modifiers.js';
import { grantXp } from '../src/engine/progression.js';
import { createVisionGrid, hasLineOfSight, hasTrueSight, isEntityVisible, isPointVisible, updateVisionGrid } from '../src/engine/vision.js';
import { getItemIcon, ICONS } from '../src/ui/icons.js';

const ROOT = new URL('../', import.meta.url);
const PNG = '89504e470d0a1a0a';
const FILES = 'ward_sentry enchanted_mango blood_grenade quelling_blade circlet slippers mantle gauntlets null_talisman bracer wind_lace void_stone staff_of_wizardry cyclone recipe'.split(' ');
const CRAFTS = ['wraith_band', 'bracer', 'null_talisman', 'magic_wand', 'cyclone'];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

function setup(mode = 'sandbox') {
  const game = createEngine({ mode, botEnabled: false, skipPrematch: true, random: () => 0.9 });
  if (mode === 'sandbox') game.sandboxSkipPrematch();
  const state = game.state;
  const { hero, entities: { direHero: foe } } = state;
  state.units = [hero, foe];
  state.creeps = [];
  state.trees = [];
  state.nextWaveAt = Infinity;
  for (const [unit, across] of [[hero, -80], [foe, 80]]) {
    Object.assign(unit, laneToWorld(0, across), { gold: 10000, hpRegen: 0, manaRegen: 0 });
    game.issueStopCommand(unit.id);
  }
  const buy = (id, unit = hero) => assert.ok(game.buyItem(unit.id, id), id);
  const craft = (id) => UPGRADE_COMPONENTS[id].forEach((part) => buy(part));
  const slot = (id, unit = hero) => unit.inventory.findIndex((item) => item?.id === id);
  return { game, state, hero, foe, buy, craft, slot };
}

test('all official item images are valid PNGs and all 47 protected files retain their original SHA-256', () => {
  for (const id of FILES) {
    const data = readFileSync(new URL(`public/assets/icons/${id}.png`, ROOT));
    assert.ok(data.length > 8, id);
    assert.equal(data.subarray(0, 8).toString('hex'), PNG, id);
    assert.ok(ICONS[id].endsWith(`/assets/icons/${id}.png`));
  }
  const protectedFiles = readFileSync(new URL('tests/protected-assets.sha256', ROOT), 'utf8').trim().split(/\r?\n/);
  assert.equal(protectedFiles.length, 47);
  for (const line of protectedFiles) {
    const [sha, path] = line.split('  ');
    assert.equal(createHash('sha256').update(readFileSync(new URL(path, ROOT))).digest('hex'), sha, path);
  }
});

for (const id of CRAFTS) {
  test(`${id} requires its physical recipe in inventory and in a courier shipment`, () => {
    const { game, hero, buy, slot } = setup();
    const parts = UPGRADE_COMPONENTS[id];
    const recipe = parts.at(-1);
    assert.equal(getItemIcon({ id: recipe }), 'recipe');
    const startGold = hero.gold;
    for (const part of parts.slice(0, -1)) buy(part);
    assert.equal(slot(id), -1);
    assert.equal(game.buyItem(hero.id, id), false);
    assert.ok(game.pinQuickbuy(id));
    assert.ok(game.buyQuickbuy(recipe));
    assert.ok(slot(id) >= 0);
    assert.equal(slot(recipe), -1);
    assert.equal(startGold - hero.gold, ITEMS[id].cost);

    const remote = setup('multiplayer');
    const { game: online, state, hero: receiver } = remote;
    const courier = state.couriers.radiant;
    for (const part of parts.slice(0, -1)) remote.buy(part);
    assert.equal(receiver.stash.some((item) => item?.id === id), false);
    assert.ok(online.commandCourierDeliver('radiant'));
    Object.assign(courier, { x: receiver.x, y: receiver.y });
    online.update(1 / 120);
    assert.equal(remote.slot(id), -1);
    remote.buy(recipe);
    courier.status = 'idle_base';
    assert.ok(online.commandCourierDeliver('radiant'));
    online.update(1 / 120);
    assert.ok(remote.slot(id) >= 0);
    assert.equal(receiver.stash.some(Boolean), false);
    assert.equal(courier.cargo.length, 0);
  });
}

test('Mango stacks to three and each active charge gives regeneration and restores 100 mana on use', () => {
  const { game, state, hero, buy } = setup();
  for (let i = 0; i < 4; i++) buy('enchanted_mango');
  assert.deepEqual(hero.inventory.slice(0, 2).map((item) => item.charges), [3, 1]);
  near(hero.hpRegen, 1.6);
  hero.mana = 25;
  assert.ok(game.useItem(hero.id, 0));
  assert.equal(hero.mana, 125);
  assert.equal(hero.inventory[0].charges, 2);
  near(hero.hpRegen, 1.2);
  assert.ok(state.itemEffects.some(({ id }) => id === 'mango'));
});

test('Blood Grenade gives 50 HP per slot, flies, applies magic damage and slows for five seconds', () => {
  const { game, state, hero, foe, buy, slot } = setup();
  buy('blood_grenade');
  buy('blood_grenade');
  assert.equal(hero.maxHp, 650);
  assert.ok(game.issueGrenadeCommand(slot('blood_grenade'), foe.x, foe.y));
  assert.equal(state.projectiles[0].speed, 1100);
  assert.equal(hero.inventory[0].charges, 1);
  assert.equal(hero.inventory[0].cooldown, 10);
  assert.equal(game.issueGrenadeCommand(0, foe.x, foe.y), false);
  game.update(0.15);
  near(600 - foe.hp, magicDamage(foe, 50));
  near(getMoveSpeed(foe), 305 * 0.85);
  game.update(5);
  near(600 - foe.hp, magicDamage(foe, 125));
  assert.equal(foe.modifiers.blood_grenade, undefined);
  game.sandboxRefresh();
  assert.ok(game.issueGrenadeCommand(0, foe.x, foe.y));
  assert.equal(hero.maxHp, 600);
});

test('Wind Lace stacks with boots, Void Stone and Staff give their stats, and Null scales total mana', () => {
  const { hero, game, buy, craft, slot } = setup();
  buy('wind_lace');
  buy('wind_lace');
  assert.equal(hero.moveSpeed, 325);
  buy('boots');
  assert.equal(hero.moveSpeed, 370);
  buy('void_stone');
  near(hero.manaRegen, 1.75);
  buy('staff_of_wizardry');
  assert.equal(hero.bonusAttributes.int, 10);
  assert.equal(hero.maxMana, 400);
  assert.ok(game.sellItem(hero.id, slot('wind_lace')));
  assert.equal(hero.moveSpeed, 370);
  craft('null_talisman');
  near(hero.maxMana, 460 * 1.03);
  grantXp(game.state, hero, LEVEL_THRESHOLDS[1]);
  near(hero.maxMana, 495 * 1.03);
});

test('Quelling adds creep damage for ranged and melee attacks, excluding heroes and towers', () => {
  const { game, state, hero, foe, buy } = setup();
  const creep = { ...foe, id: 'target-creep', type: 'creep', armor: 0, radius: 15 };
  state.entities[creep.id] = creep;
  state.units = [hero, foe];
  buy('quelling_blade');
  const hit = (target, bonus) => {
    const hp = target.hp;
    hero.angle = Math.atan2(target.y - hero.y, target.x - hero.x);
    hero.cooldownRemaining = 0;
    game.issueAttackCommand(target.id);
    game.update(0.6);
    near(hp - target.hp, physicalDamage(state, target, hero.attackDamage + bonus));
    game.issueStopCommand();
  };
  hit(creep, 4);
  hit(foe, 0);
  const tower = state.entities.direT1;
  Object.assign(tower, { x: foe.x, y: foe.y });
  hit(tower, 0);
  hero.projectileSpeed = 0;
  hit(creep, 8);
});

test('Cyclone dispels by allegiance, interrupts casts, grants invulnerability and permits point-blank Requiem', () => {
  const { game, state, hero, foe, craft, slot } = setup();
  Object.assign(hero, laneToWorld(0, -65), { angle: Math.PI / 4 });
  Object.assign(foe, laneToWorld(0, 65));
  craft('cyclone');
  hero.mana = hero.maxMana;
  foe.modifiers.tango = { remaining: 5, regeneration: { hpRegen: 5 } };
  foe.casting = { slot: 'R', remaining: 1.67 };
  foe.tpChannel = { remaining: 3 };
  assert.ok(game.issueCycloneCommand(slot('cyclone'), foe.id));
  assert.equal(hero.inventory[slot('cyclone')].cooldown, 23);
  assert.equal(foe.modifiers.tango, undefined);
  assert.equal(foe.casting, null);
  assert.equal(foe.tpChannel, null);
  assert.equal(foe.modifiers.cyclone.remaining, 2.5);
  state.projectiles.push({ ...foe, attackerId: hero.id, targetId: foe.id, damage: 900, speed: 1100 });
  game.issueMoveCommand(foe.x, foe.y);
  game.update(0.9);
  assert.ok(Math.hypot(hero.x - foe.x, hero.y - foe.y) < 4);
  assert.equal(foe.hp, 600);
  grantXp(state, hero, LEVEL_THRESHOLDS[5]);
  assert.ok(game.levelUpAbility(hero.id, 'requiem'));
  hero.mana = hero.maxMana;
  hero.souls = 3;
  assert.ok(game.castAbility(hero.id, 'R'));
  game.update(1.61);
  assert.equal(foe.modifiers.cyclone, undefined);
  near(600 - foe.hp, magicDamage(foe, 50));
  game.update(0.25);
  assert.ok(600 - foe.hp > magicDamage(foe, 50 + 2 * 80));
  game.sandboxRefresh();
  for (const id of ['razeStack', 'fear', 'requiemSlow', 'blood_grenade']) hero.modifiers[id] = { remaining: 7 };
  assert.equal(game.issueCycloneCommand(slot('cyclone'), null), false);
  delete hero.modifiers.fear;
  assert.ok(game.issueCycloneCommand(slot('cyclone'), null));
  assert.deepEqual(Object.keys(hero.modifiers), ['cyclone']);
});

test('Sentry has twelve seconds of ordinary vision, persistent detection, two hits, and no bounty', () => {
  const { game, state, hero, foe, buy, slot } = setup();
  // Keep the sentry and its target outside either tower's detection and ordinary vision.
  for (const side of ['radiant', 'dire']) state.entities[side + 'T1'].x = 0;
  const point = laneToWorld(0, 35);
  const nearby = laneToWorld(0, 66);
  buy('observer_ward', foe);
  assert.ok(game.issueWardCommand(slot('observer_ward', foe), point.x, point.y, foe.id));
  const [observer] = state.wards;
  assert.equal(isEntityVisible(state, hero.team, observer), false);
  buy('ward_sentry');
  assert.ok(game.issueWardCommand(slot('ward_sentry'), nearby.x, nearby.y));
  const sentry = state.wards.at(-1);
  assert.equal(sentry.expiresAt - state.matchTime, 420);
  assert.equal(sentry.visionUntil - state.matchTime, 12);
  assert.equal(isEntityVisible(state, hero.team, observer), true);
  assert.equal(isEntityVisible(state, foe.team, sentry), false);
  buy('ward_sentry', foe);
  assert.ok(game.issueWardCommand(slot('ward_sentry', foe), point.x, point.y, foe.id));
  const enemySentry = state.wards.at(-1);
  assert.ok(isEntityVisible(state, hero.team, enemySentry));
  const gold = hero.gold;
  for (let i = 0; i < 2; i++) {
    const time = state.matchTime;
    for (const ward of [observer, enemySentry]) {
      state.projectiles.push({ ...ward, attackerId: hero.id, targetId: ward.id, damage: 1, speed: 800 });
    }
    game.update(1 / 120);
    near(hero.gold - gold, state.matchTime * 1.5);
    assert.ok(state.matchTime > time);
    assert.equal(observer.hp, 1 - i);
    assert.equal(enemySentry.hp, 1 - i);
  }
  assert.equal(observer.alive, false);
  assert.equal(enemySentry.alive, false);
  Object.assign(hero, laneToWorld(0, -850));
  assert.ok(isPointVisible(state, hero.team, nearby.x, nearby.y));
  state.matchTime = sentry.visionUntil;
  assert.equal(isPointVisible(state, hero.team, nearby.x, nearby.y), false);
  assert.ok(hasTrueSight(state, hero.team, nearby.x, nearby.y));
  state.matchTime = sentry.expiresAt;
  assert.equal(hasTrueSight(state, hero.team, nearby.x, nearby.y), false);
});

test('T1 grants True Sight out to 700 but does not extend ordinary vision', () => {
  const { state, hero } = setup();
  const tower = state.entities.radiantT1;
  Object.assign(tower, laneToWorld(0));
  state.units.push(tower);
  const ward = { x: tower.x + 700, y: tower.y, type: 'ward', team: 'dire', expiresAt: 180 };
  assert.ok(hasTrueSight(state, 'radiant', ward.x, ward.y));
  assert.equal(isEntityVisible(state, 'radiant', ward), false);
  Object.assign(hero, { x: ward.x, y: ward.y });
  assert.ok(isEntityVisible(state, 'radiant', ward));
  ward.x += 1;
  assert.equal(isEntityVisible(state, 'radiant', ward), false);
});

for (const side of ['radiant', 'dire']) {
  test(`${side} snapshots enforce planted-tree shadows and True Sight and transmit item effects`, () => {
    const { game, state, hero, foe } = setup('multiplayer');
    const [player, enemy] = side === 'radiant' ? [hero, foe] : [foe, hero];
    for (const team of ['radiant', 'dire']) state.entities[team + 'T1'].x = 0;
    const center = laneToWorld(0);
    const visibleEnemy = () => fogFilter(state, side).entities.find((unit) => unit.id === enemy.id);
    assert.ok(visibleEnemy());
    player.inventory[0] = { id: 'iron_branch', cooldown: 0 };
    player.inventory[1] = { id: 'quelling_blade', cooldown: 0 };
    player.inventory[2] = { id: 'ward_sentry', charges: 1, cooldown: 0 };
    player.inventory[3] = { id: 'blood_grenade', charges: 1, cooldown: 0 };
    player.inventory[4] = { id: 'cyclone', cooldown: 0 };
    enemy.inventory[0] = { id: 'observer_ward', charges: 1, cooldown: 0 };
    assert.ok(applyCommand(game, enemy.team, 'issueWardCommand', [0, enemy.x, enemy.y]));
    assert.equal(fogFilter(state, side).wards.length, 0);
    assert.ok(applyCommand(game, side, 'issueWardCommand', [2, player.x, player.y]));
    assert.equal(fogFilter(state, side).wards.length, 2);
    assert.ok(applyCommand(game, side, 'issuePlantCommand', [0, center.x, center.y]));
    const tree = state.trees[0];
    assert.equal(hasLineOfSight(player, enemy, state), false);
    const grid = createVisionGrid();
    updateVisionGrid(state, side, grid);
    const cell = Math.floor(enemy.y / grid.dy) * grid.size + Math.floor(enemy.x / grid.dx);
    assert.equal(grid.visible[cell], 0);
    assert.equal(visibleEnemy(), undefined);
    assert.equal(fogFilter(state, side).wards.length, 1);
    const escort = ['creep', 'courier'].map((type) => ({ ...enemy, id: `fog-${type}`, type }));
    state.units.push(...escort);
    assert.ok(escort.every((unit) => !fogFilter(state, side).entities.some(({ id }) => id === unit.id)));
    assert.ok(applyCommand(game, side, 'issueQuellingCommand', [1, tree.id]));
    assert.equal(player.inventory[1].cooldown, 4);
    assert.ok(visibleEnemy());
    assert.ok(escort.every((unit) => fogFilter(state, side).entities.some(({ id }) => id === unit.id)));
    state.units.splice(-escort.length);
    updateVisionGrid(state, side, grid);
    assert.equal(grid.visible[cell], 1);
    assert.equal(fogFilter(state, side).wards.length, 2);
    assert.ok(applyCommand(game, side, 'issueGrenadeCommand', [3, enemy.x, enemy.y]));
    assert.equal(fogFilter(state, enemy.team).projectiles[0].kind, 'blood_grenade');
    game.update(0.15);
    assert.ok(visibleEnemy().modifiers.blood_grenade);
    assert.ok(applyCommand(game, side, 'issueCycloneCommand', [4, enemy.id]));
    assert.equal(visibleEnemy().modifiers.cyclone.remaining, 2.5);
    assert.equal(fogFilter(state, enemy.team).entities.find((unit) => unit.id === enemy.id).modifiers.cyclone.remaining, 2.5);
  });
}

test('a map tree blocks vision until Tango cuts it and a planted tree stops blocking on expiry', () => {
  const { game, state, hero, foe, buy } = setup();
  const center = laneToWorld(0);
  state.trees.push({ ...center, id: 'map-tree', radius: 16, alive: true });
  assert.equal(isEntityVisible(state, hero.team, foe), false);
  buy('tango');
  assert.ok(game.issueTangoCommand(0, 'map-tree'));
  assert.equal(isEntityVisible(state, hero.team, foe), true);
  state.trees = [];
  buy('iron_branch');
  assert.ok(game.issuePlantCommand(1, center.x, center.y));
  assert.equal(isEntityVisible(state, hero.team, foe), false);
  game.update(20);
  assert.equal(state.trees.length, 0);
  assert.equal(isEntityVisible(state, hero.team, foe), true);
});
