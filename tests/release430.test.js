import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { fogFilter } from '../server/fogFilter.js';
import { getAbilityStats } from '../src/engine/abilities.js';
import { magicDamage } from '../src/engine/attributes.js';
import { GAME_VERSION } from '../src/engine/config.js';
import { createUnit } from '../src/engine/entities.js';
import { getAvailableItems, getSellPrice, ITEMS, updateItems } from '../src/engine/items.js';
import { FOREST_END, FOREST_FLANK, getBlinkDestination, laneToWorld, worldToLane } from '../src/engine/map.js';
import { getAttackDamage, getEffectiveManaRegen, getManaCost, getMoveSpeed, physicalDamage } from '../src/engine/modifiers.js';
import { moveUnit, resolveAlliedHeroCollision, turnToward } from '../src/engine/movement.js';
import { getQuickbuyComponents } from '../src/engine/quickbuy.js';
import { pickupRune, POWER_TYPES, updateRunes } from '../src/engine/runes.js';
import { pickSmartAttackTarget } from '../src/engine/touchControls.js';
import { nearbyTrees } from '../src/engine/treeSpatial.js';
import { createTrees, cutTree } from '../src/engine/trees.js';
import { hasLineOfSight, isEntityVisible, isInvisible } from '../src/engine/vision.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { ICONS } from '../src/ui/icons.js';
import { createLaneMatch } from './laneMatch.js';

function fixture() {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => 0.9 });
  const { state } = game;
  const { hero } = state;
  state.nextWaveAt = Infinity;
  Object.assign(hero, laneToWorld(0));
  game.issueStopCommand();
  hero.gold = 30000;
  const buy = (...ids) => ids.forEach((id) => assert.equal(game.buyItem(hero.id, id), true, id));
  const slot = (id) => hero.inventory.findIndex((item) => item?.id === id);
  const use = (id) => assert.equal(game.useItem(hero.id, slot(id)), true, id);
  return { game, state, hero, enemy: state.entities.direHero, buy, use, slot };
}

function collect(state, hero, type) {
  const rune = { x: hero.x, y: hero.y, id: 'release430-rune', type };
  state.runes[0] = rune;
  assert.ok(pickupRune(state, hero, rune));
}

function shoot(state, attacker, target, damage) {
  state.projectiles.push({ ...target, attackerId: attacker.id, targetId: target.id, damage, speed: 800 });
}

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} ≠ ${expected}`);

test('scheduled runes replace expired spawns, alternate types, and use either spot', () => {
  const { state } = fixture();
  assert.deepEqual(POWER_TYPES, ['dd', 'haste', 'regen', 'arcane', 'shield', 'invis']);
  for (const time of [120, 240]) {
    state.matchTime = time;
    updateRunes(state, () => 0);
    assert.deepEqual(state.runes.map(({ x, y }) => ({ x, y })), state.map.runeSpots);
    assert.deepEqual(state.runes.map(({ type }) => type), ['water', 'water']);
  }
  let previous;
  for (const [time, spot] of [[360, 0], [480, 1], [600, 0]]) {
    state.matchTime = time;
    updateRunes(state, () => spot * .75);
    assert.equal(state.runes.filter(Boolean).length, 1);
    const rune = state.runes[spot];
    assert.ok(POWER_TYPES.includes(rune.type));
    assert.notEqual(rune.type, previous);
    previous = rune.type;
  }
});

test('DD, Haste, Regeneration and Arcane affect live combat and items', () => {
  const { game, state, hero, enemy, buy, use, slot } = fixture();
  collect(state, hero, 'dd');
  near(getAttackDamage(hero), hero.attackDamage + hero.baseAttackDamage);
  assert.equal(hero.modifiers.dd.remaining, 45);
  collect(state, hero, 'haste');
  hero.modifiers.razeStack = { slow: .4, remaining: 7 };
  assert.equal(getMoveSpeed(hero), 550);
  assert.equal(hero.modifiers.haste.remaining, 22);
  hero.hp = 100;
  hero.mana = 20;
  collect(state, hero, 'regen');
  assert.equal(hero.modifiers.regen.remaining, 30);
  game.update(1);
  near(hero.hp, 100 + hero.hpRegen + hero.maxHp * .06);
  near(hero.mana, 20 + hero.manaRegen + hero.maxMana * .06);
  const creep = createUnit('enemy-creep', 'creep', enemy.team, enemy, { maxHp: 200 });
  state.entities[creep.id] = creep;
  shoot(state, creep, hero, 20);
  game.update(.01);
  assert.equal(hero.modifiers.regen, undefined);
  buy('phase_boots');
  collect(state, hero, 'arcane');
  assert.equal(hero.modifiers.arcane.remaining, 50);
  near(getAbilityStats(hero, 'Q').mana, 52.5);
  near(getAbilityStats(hero, 'Q').cooldown, 7.5);
  use('phase_boots');
  near(hero.inventory[slot('phase_boots')].cooldown, 6);
});

test('Shield absorbs mitigated damage before HP and Bottle stores, refills and auto-activates', () => {
  const { game, state, hero, enemy, buy, use, slot } = fixture();
  buy('bottle');
  const bottle = hero.inventory[slot('bottle')];
  bottle.charges = 0;
  hero.hp = 200;
  hero.mana = 15;
  collect(state, hero, 'water');
  assert.deepEqual([hero.hp, hero.mana, bottle.charges], [240, 95, 2]);
  collect(state, hero, 'shield');
  assert.equal(bottle.charges, 3);
  assert.equal(bottle.storedRuneTimer, 90);
  assert.equal(hero.modifiers.shield, undefined);
  use('bottle');
  const shield = hero.modifiers.shield;
  assert.equal(shield.remaining, 75);
  assert.equal(shield.barrier, hero.maxHp * .5);
  hero.hp = hero.maxHp;
  hero.hpRegen = 0;
  const hit = physicalDamage(state, hero, 100);
  shoot(state, enemy, hero, 100);
  game.update(.01);
  assert.equal(hero.hp, hero.maxHp);
  near(shield.barrier, shield.capacity - hit);
  const remaining = shield.barrier;
  shoot(state, enemy, hero, 900);
  game.update(.01);
  assert.equal(hero.modifiers.shield, undefined);
  near(hero.hp, Math.max(0, hero.maxHp - physicalDamage(state, hero, 900) + remaining));
  collect(state, hero, 'arcane');
  updateItems(state, hero, 89.99);
  assert.equal(hero.modifiers.arcane, undefined);
  updateItems(state, hero, .01);
  assert.equal(bottle.storedRune, null);
  assert.equal(hero.modifiers.arcane.remaining, 50);
});

test('Invisibility fades in, is revealed by True Sight and breaks on orders that execute an attack, spell or item', () => {
  const { game, state, hero, enemy, buy, use } = fixture();
  Object.assign(enemy, laneToWorld(0, 130));
  game.issueStopCommand(enemy.id);
  for (const unit of state.units) if (unit.structure) unit.alive = false;
  collect(state, hero, 'invis');
  assert.equal(isInvisible(hero), false);
  game.update(2);
  assert.equal(isInvisible(hero), true);
  near(hero.modifiers.invis.remaining, 45);
  const enemySeesHero = () => fogFilter(state, enemy.team).entities.some(({ id }) => id === hero.id);
  assert.equal(enemySeesHero(), false);
  const ward = { ...laneToWorld(0, 100), id: 'detection', type: 'ward', team: enemy.team, sentry: true, expiresAt: 180 };
  state.wards.push(ward);
  assert.equal(enemySeesHero(), true);
  ward.expiresAt = state.matchTime;
  assert.equal(enemySeesHero(), false);
  game.issueAttackCommand(enemy.id);
  game.update(.8);
  assert.equal(hero.modifiers.invis, undefined);
  assert.equal(enemySeesHero(), true);
  hero.abilities.raze = 1;
  collect(state, hero, 'invis');
  assert.ok(game.castAbility(hero.id, 'Q'));
  assert.equal(hero.modifiers.invis, undefined);
  buy('phase_boots');
  collect(state, hero, 'invis');
  use('phase_boots');
  assert.equal(hero.modifiers.invis, undefined);
});

test('hidden high-ground tower is absent from both snapshots and attack picks until an ally gives vision', () => {
  const { game, state, hero, enemy } = fixture();
  Object.assign(hero, laneToWorld(120));
  enemy.alive = false;
  const tower = state.entities.direT1;
  Object.assign(tower, laneToWorld(355));
  const canSee = () => fogFilter(state, hero.team).entities.some(({ id }) => id === tower.id);
  assert.equal(hasLineOfSight(hero, tower, state), false);
  assert.equal(canSee(), false);
  game.issueAttackCommand(tower.id);
  assert.equal(hero.attackTargetId, null);
  assert.equal(pickSmartAttackTarget(state, hero.team), null);
  const ally = createUnit('vision-creep', 'creep', hero.team, laneToWorld(333), { maxHp: 200 });
  Object.assign(ally, { destination: { x: ally.x, y: ally.y }, waypoints: [], turnRate: 10 });
  state.units.push(ally);
  state.entities[ally.id] = ally;
  assert.equal(canSee(), true);
  assert.equal(pickSmartAttackTarget(state, hero.team), tower);
  game.issueAttackCommand(tower.id);
  assert.equal(hero.attackTargetId, tower.id);
  ally.alive = false;
  game.update(.01);
  assert.equal(hero.attackTargetId, null);
  assert.equal(canSee(), false);
  const ward = { id: 'vision-ward', ...laneToWorld(333), type: 'ward', team: hero.team, expiresAt: 180 };
  state.wards.push(ward);
  assert.equal(isEntityVisible(state, hero.team, tower), true);
  assert.equal(canSee(), true);
  game.resetMatch({ skipPrematch: true });
  assert.equal(state.wards.length, 0);
  assert.equal(canSee(), false);
});

test('boots use the best flat speed, Phase speeds turning and ignores unit collision, Arcane restores allied mana', () => {
  const { game, state, hero, buy, use, slot } = fixture();
  const { moveSpeed, attackDamage, armor, maxMana, manaRegen } = hero;
  buy('boots', 'recipe_phase_boots');
  assert.equal(hero.inventory[slot('phase_boots')].id, 'phase_boots');
  near(hero.moveSpeed, moveSpeed + 45);
  near(hero.attackDamage, attackDamage + 15);
  near(hero.armor, armor + 4);
  const partner = { ...hero, ...laneToWorld(0, 20), id: 'mana-ally', mana: 0 };
  state.units.push(partner);
  assert.ok(resolveAlliedHeroCollision(partner, hero, partner.x, partner.y));
  use('phase_boots');
  assert.equal(resolveAlliedHeroCollision(partner, hero, partner.x, partner.y), false);
  near(getMoveSpeed(hero), (moveSpeed + 45) * 1.1);
  hero.angle = 0;
  const turn = turnToward(hero, hero.x, hero.y + 1, 1);
  near(turn, 1 - Math.PI / (4 * hero.turnRate));
  near(hero.inventory[slot('phase_boots')].cooldown, 8);
  buy('arcane_boots');
  near(hero.moveSpeed, moveSpeed + 50);
  near(hero.maxMana, maxMana + 150);
  near(hero.manaRegen, manaRegen + .25);
  state.units.pop();
  game.update(.01);
  assert.equal(hero.modifiers.basilius.manaRegen, 1);
  near(getEffectiveManaRegen(hero), manaRegen + 1.25);
  state.units.push(partner);
  hero.mana = 0;
  use('arcane_boots');
  near(hero.mana, 175);
  near(partner.mana, 175);
  near(hero.inventory[slot('arcane_boots')].cooldown, 50);
  assert.ok(state.soundEvents.some(({ id }) => id === 'replenish_mana'));
});

test('all Treads paths assemble, preserve inventory activation, and cycle attributes', () => {
  for (const [part, attr] of [['belt_of_strength', 'str'], ['boots_of_elves', 'agi'], ['robe', 'int']]) {
    const { game, hero, buy, use, slot } = fixture();
    buy('boots');
    assert.ok(game.moveItem(hero.id, { storage: 'inventory', slot: 0 }, { storage: 'backpack', slot: 0 }));
    assert.ok(game.moveItem(hero.id, { storage: 'backpack', slot: 0 }, { storage: 'inventory', slot: 0 }));
    const delay = hero.inventory[0].backpackCooldown;
    buy('gloves', part);
    const treads = hero.inventory[slot('power_treads')];
    assert.equal(treads.treadAttr, attr);
    assert.equal(treads.backpackCooldown, delay);
    assert.equal(getSellPrice(treads), 1400);
    updateItems(game.state, hero, delay);
    use('power_treads');
    assert.notEqual(treads.treadAttr, attr);
  }
});

const parts = {
  kaya: ['staff_of_wizardry', 'robe', 'recipe_kaya'],
  sange: ['ogre_axe', 'belt_of_strength', 'recipe_sange'],
  yasha: ['blade_of_alacrity', 'boots_of_elves', 'recipe_yasha'],
};

test('Kaya, Sange, Yasha and each pair apply their unique stats through crafted inventories', () => {
  for (const [id, stats] of [
    ['kaya', { spellAmp: .12, manaRestoration: .30, manaCostReduction: 0 }],
    ['sange', { slowResistance: .25, healthRestoration: .16 }],
    ['yasha', { attackSpeedBonus: 15, moveSpeedRate: .10 }],
    ['kaya_and_sange', { spellAmp: .16, manaRestoration: .50, manaCostReduction: .25, slowResistance: .25, healthRestoration: .20 }],
    ['sange_and_yasha', { slowResistance: .25, healthRestoration: .20, attackSpeedBonus: 20, moveSpeedRate: .12 }],
    ['yasha_and_kaya', { spellAmp: .16, manaRestoration: .50, attackSpeedBonus: 20, moveSpeedRate: .12, castSpeed: .25 }],
  ]) {
    const { hero, buy, slot } = fixture();
    const components = id.split('_and_');
    buy(...components.flatMap((part) => parts[part]));
    assert.ok(slot(id) >= 0, id);
    for (const [stat, expected] of Object.entries(stats)) near(hero[stat] ?? 0, expected);
    near(getManaCost(hero, 100), 100 * (1 - (stats.manaCostReduction ?? 0)));
    near(getAbilityStats(hero, 'Q').castPoint, .55 / (1 + (stats.castSpeed ?? 0)));
    if (components.length === 1) {
      buy(...parts[id]);
      for (const [stat, expected] of Object.entries(stats)) {
        if (stat !== 'attackSpeedBonus') near(hero[stat] ?? 0, expected);
      }
    }
  }
});

test('paired Quickbuy expands missing parts and completes on the last purchased recipe', () => {
  const { game, state, hero, slot } = fixture();
  assert.ok(game.pinQuickbuy('yasha_and_kaya'));
  const expected = [...parts.yasha, ...parts.kaya];
  for (const next of expected) {
    const missing = getQuickbuyComponents('yasha_and_kaya', getAvailableItems(hero, state));
    assert.equal(missing[0], next);
    assert.ok(game.buyQuickbuy());
  }
  assert.ok(slot('yasha_and_kaya') >= 0);
  assert.equal(hero.quickbuyTarget, null);
  assert.equal(getSellPrice(hero.inventory[slot('yasha_and_kaya')]), 4000);
});

test('item bonuses amplify actual spell damage, healing, mana restores and slow resistance', () => {
  const { game, state, hero, enemy, buy, use } = fixture();
  buy(...parts.kaya);
  hero.abilities.raze = 1;
  hero.angle = -Math.PI / 4;
  Object.assign(enemy, laneToWorld(105), { hpRegen: 0 });
  game.issueStopCommand(enemy.id);
  const damage = magicDamage(enemy, 90 * 1.12);
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(.55);
  near(enemy.hp, enemy.maxHp - damage);
  buy('enchanted_mango');
  hero.mana = 0;
  use('enchanted_mango');
  near(hero.mana, 130);
  buy(...parts.sange);
  hero.modifiers.blood_grenade = { slow: .15, remaining: 5 };
  near(getMoveSpeed(hero), hero.moveSpeed * (1 - .15 * .75));
  near(getAbilityStats(hero, 'Q').mana, 56.25);
  buy('faerie_fire');
  hero.hp = 100;
  use('faerie_fire');
  near(hero.hp, 202);
  collect(state, hero, 'arcane');
  near(getAbilityStats(hero, 'Q').mana, 39.375);
});

test('perimeter trees block exits and stay in the shared spatial index', () => {
  const trees = createTrees();
  for (const along of [-2630, -1800, -777, 0, 777, 1800, 2630]) {
    for (const side of [-1, 1]) {
      const hero = { ...laneToWorld(along), radius: 22 };
      const end = laneToWorld(along, side * (FOREST_FLANK + 100));
      assert.equal(moveUnit(hero, end.x, end.y, false, trees), false);
      assert.ok(Math.abs(worldToLane(hero.x, hero.y).across) < FOREST_FLANK);
      const blink = getBlinkDestination(hero, end.x, end.y);
      assert.ok(Math.abs(worldToLane(blink.x, blink.y).across) < FOREST_FLANK);
    }
  }
  for (const side of [-1, 1]) {
    const hero = { ...laneToWorld(side * 3155), radius: 22 };
    const end = laneToWorld(side * (FOREST_END + 25));
    assert.equal(moveUnit(hero, end.x, end.y, false, trees), false);
    assert.ok(Math.abs(worldToLane(hero.x, hero.y).along) < FOREST_END);
  }
  for (const tree of trees.filter(({ isBoundary }) => isBoundary)) {
    const { x, y } = tree;
    assert.equal(cutTree(tree), false);
    const fits = (t) => Math.abs(x - t.x) <= t.radius + 29 && Math.abs(y - t.y) <= t.radius + 29;
    assert.deepEqual(new Set([...nearbyTrees(trees, x - 29, y - 29, x + 29, y + 29)].filter(fits)),
      new Set(trees.filter(fits)));
  }
});

test('4.3.0 metadata, all 15 icon mappings and all protected hashes are exact', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '4.3.0')?.type, 'minor');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
  assert.equal(CHANGELOG[0].type, 'minor');
  const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
  const lock = JSON.parse(read('package-lock.json'));
  assert.deepEqual([JSON.parse(read('package.json')).version, lock.version, lock.packages[''].version],
    [GAME_VERSION, GAME_VERSION, GAME_VERSION]);
  const directory = 'public/assets/icons/';
  const actual = readdirSync(new URL('../' + directory, import.meta.url)).map((file) => directory + file);
  actual.push('src/ui/labels.js');
  const expected = new Map(read('tests/release430-protected.sha256').toString().trim().split(/\r?\n/)
    .map((row) => row.split('  ').reverse()));
  assert.deepEqual(actual.sort(), [...expected.keys()].sort());
  for (const [file, hash] of expected) assert.equal(createHash('sha256').update(read(file)).digest('hex'), hash, file);
  const ids = ['phase_boots', 'arcane_boots', 'gloves', 'belt_of_strength', 'boots_of_elves', 'robe', 'ogre_axe',
    'blade_of_alacrity', 'staff_of_wizardry', 'kaya', 'sange', 'yasha', 'kaya_and_sange', 'sange_and_yasha', 'yasha_and_kaya'];
  for (const id of ids) {
    assert.ok(ITEMS[id]);
    assert.equal(ICONS[id], `/assets/icons/${id}.png`);
    assert.equal(read(directory + id + '.png').subarray(1, 4).toString(), 'PNG');
  }
});
