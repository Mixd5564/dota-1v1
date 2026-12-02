import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gainSouls, getAbilityStats, WAVE_RANGE } from '../src/engine/abilities.js';
import { getAttribute, magicDamage } from '../src/engine/attributes.js';
import { AGHANIM, ATTRIBUTE_STATS, GAME_VERSION, WORLD } from '../src/engine/config.js';
import { createEngine } from '../src/engine/engine.js';
import { createUnit } from '../src/engine/entities.js';
import { getSellPrice, ITEMS } from '../src/engine/items.js';
import { getElevation, laneToWorld, worldToLane } from '../src/engine/map.js';
import { getMoveSpeed } from '../src/engine/modifiers.js';
import { distanceBetween } from '../src/engine/movement.js';
import { getSoulLimit } from '../src/engine/talents.js';
import { CHANGELOG } from '../src/ui/changelogData.js';
import { ICONS } from '../src/ui/icons.js';

const { scepter, shard } = AGHANIM;
const teams = ['radiant', 'dire'];
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);
const slot = (storage, index) => ({ storage, slot: index });

function setup(mode = 'sandbox', start = true) {
  const game = createEngine({ mode, botEnabled: false, skipPrematch: start && mode !== 'sandbox', random: () => 0.9 });
  game.state.nextWaveAt = Infinity;
  if (start && mode === 'sandbox') game.sandboxSkipPrematch();
  for (const team of teams) game.state.entities[team + 'Hero'].gold = 10_000;
  return game;
}

function place(game, hero, along, facing = -Math.PI / 4) {
  Object.assign(hero, laneToWorld(along), { angle: facing, hpRegen: 0 });
  game.issueStopCommand(hero.id);
  delete hero.modifiers.fountainRejuvenation;
}

test('3.5.0 adds two genuine PNG files and preserves the 47 protected asset hashes', () => {
  for (const { id } of [scepter, shard]) {
    const bytes = readFileSync(new URL(`../public/assets/icons/${id}.png`, import.meta.url));
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(bytes.length > 24 && bytes.toString('ascii', 12, 16) === 'IHDR');
    assert.ok(ICONS[id].endsWith(`/assets/icons/${id}.png`));
  }
  const hashes = readFileSync(new URL('./protected-assets.sha256', import.meta.url), 'utf8').trim().split(/\r?\n/);
  assert.equal(hashes.length, 47);
  assert.equal(new Set(hashes.map((line) => line.split('  ')[1])).size, 47);
  for (const entry of hashes) {
    const [sha, path] = entry.split('  ');
    const bytes = readFileSync(new URL(`../${path}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha, path);
  }
  assert.equal(CHANGELOG.find(({ version }) => version === '3.5.0')?.type, 'minor');
  assert.equal(CHANGELOG[0].version, GAME_VERSION);
});

test('both sides have separated tower ranges, safe river high ground and compact reachable bases', () => {
  const game = setup();
  const { entities, map, couriers } = game.state;
  const spacing = [];
  for (const [index, team] of teams.entries()) {
    const [t1, t2, t3, ancient, fountain] = ['T1', 'T2', 'T3', 'Ancient', 'Fountain'].map((id) => entities[team + id]);
    for (const [left, right] of [[t1, t2], [t2, t3]]) {
      assert.ok(distanceBetween(left, right) > left.attackRange + right.attackRange + 20);
    }
    const riverRamp = [map.radiantStairs, map.direStairs][index];
    assert.ok(distanceBetween(t1, laneToWorld(riverRamp.highAlong)) > t1.attackRange);
    const ramp = map.baseRamps[index];
    assert.equal(getElevation(t2.x, t2.y), 1);
    assert.equal(getElevation(t3.x, t3.y), 2);
    assert.ok(Math.abs(worldToLane(t3.x, t3.y).along - ramp.highAlong) <= 100);
    const gap = distanceBetween(ancient, fountain);
    assert.ok(gap > fountain.attackRange && gap <= 350);
    spacing.push(gap);
    for (const unit of [entities[team + 'Hero'], couriers[team]]) near(distanceBetween(unit, fountain), 0);
    assert.ok([fountain.x, fountain.y, WORLD.width - fountain.x, WORLD.height - fountain.y].every((n) => n > map.fountainRadius));
    assert.ok(game.sandboxJumpTo(ancient.id));
    near(distanceBetween(game.state.hero, ancient), 0);
  }
  near(spacing[0], spacing[1]);
});

test('Scepter applies flat and attribute stats, caps souls correctly and follows the full sell timer', () => {
  const game = setup();
  const { hero } = game.state;
  const old = { hp: hero.maxHp, mp: hero.maxMana, gold: hero.gold };
  hero.abilities.requiem = 2;
  const cooldown = getAbilityStats(hero, 'R').cooldown;
  const attributes = Object.fromEntries(['str', 'agi', 'int'].map((id) => [id, getAttribute(hero, id).total]));
  assert.ok(game.buyItem(hero.id, scepter.id));
  assert.equal(hero.gold, old.gold - 4200);
  assert.equal(getSellPrice(hero.inventory[0]), 4200);
  assert.equal(ITEMS[scepter.id].stats.maxHp, 175);
  assert.equal(ITEMS[scepter.id].stats.maxMana, 175);
  assert.equal(hero.maxHp - old.hp, 175 + 10 * ATTRIBUTE_STATS.str.maxHp);
  assert.equal(hero.maxMana - old.mp, 175 + 10 * ATTRIBUTE_STATS.int.maxMana);
  for (const [id, value] of Object.entries(attributes)) assert.equal(getAttribute(hero, id).total, value + 10);
  assert.equal(getAbilityStats(hero, 'R').cooldown, cooldown - 30);
  gainSouls(hero, 30);
  assert.equal(hero.souls, 25);
  assert.ok(game.moveItem(hero.id, slot('inventory', 0), slot('backpack', 0)));
  assert.equal(getSoulLimit(hero), 20);
  assert.equal(hero.souls, 20);
  assert.equal(hero.maxHp, old.hp);
  assert.equal(hero.maxMana, old.mp);
  assert.equal(getAbilityStats(hero, 'R').cooldown, cooldown);
  place(game, hero, -300);
  assert.ok(game.moveItem(hero.id, slot('backpack', 0), slot('inventory', 0)));
  assert.equal(getSoulLimit(hero), 20);
  game.update(6);
  gainSouls(hero, 10);
  assert.equal(hero.souls, 25);
  assert.equal(getSellPrice(hero.inventory[0]), 4200);
  game.update(4);
  assert.equal(getSellPrice(hero.inventory[0]), 2100);
  assert.ok(game.sellItem(hero.id, 0));
  assert.equal(hero.souls, 20);
  assert.equal(hero.maxHp, old.hp);
  assert.equal(hero.maxMana, old.mp);
  assert.equal(getAbilityStats(hero, 'R').cooldown, cooldown);
});

test('Requiem hits again on return, closes at the cast point and heals for actual post-resistance damage', () => {
  const game = setup();
  const { hero, entities, soulWaves, itemEffects } = game.state;
  const enemy = entities.direHero;
  assert.ok(game.buyItem(hero.id, scepter.id));
  place(game, hero, 0);
  place(game, enemy, 220);
  hero.hp = 300;
  hero.abilities.requiem = 1;
  hero.souls = 1;
  const { castPoint, damage } = getAbilityStats(hero, 'R');
  const before = enemy.hp;
  assert.ok(game.castAbility(hero.id, 'R'));
  game.update(castPoint);
  assert.equal(hero.abilityCooldowns.R, 60);
  game.update(1.2);
  assert.equal(soulWaves.length, 1);
  assert.equal(soulWaves[0].returning, true);
  assert.ok(distanceBetween(hero, soulWaves[0]) > WAVE_RANGE - 10);
  near(before - enemy.hp, magicDamage(enemy, damage));
  near(hero.hp, 300);
  const origin = { x: hero.x, y: hero.y };
  place(game, hero, -90);
  let healing = false;
  for (let frame = 0; frame < 13; frame++) {
    game.update(.1);
    healing ||= itemEffects.some((effect) => effect.id === 'requiem_heal' && distanceBetween(effect, hero) < 1e-6);
  }
  const returnedDamage = magicDamage(enemy, damage * .4);
  near(before - enemy.hp, magicDamage(enemy, damage) + returnedDamage);
  near(hero.hp, 300 + returnedDamage);
  assert.equal(soulWaves.length, 0);
  assert.ok(healing);
  const collapse = itemEffects.find((effect) => effect.id === 'requiem_collapse');
  assert.ok(distanceBetween(collapse, origin) < 1e-6);
});

test('Shard is available at 0:00, is absorbed with a full inventory and cannot be purchased twice', () => {
  const game = setup('sandbox', false);
  const { hero } = game.state;
  assert.equal(game.buyItem(hero.id, shard.id), false);
  game.sandboxSkipPrematch();
  for (let i = 0; i < hero.inventory.length + hero.backpack.length; i++) assert.ok(game.buyItem(hero.id, 'iron_branch'));
  assert.equal(game.state.matchTime, 0);
  const inventory = [...hero.inventory];
  const backpack = [...hero.backpack];
  const gold = hero.gold;
  assert.ok(game.buyItem(hero.id, shard.id));
  assert.equal(hero.gold, gold - 1400);
  assert.equal(hero.hasAghsShard, true);
  assert.deepEqual(hero.inventory, inventory);
  assert.deepEqual(hero.backpack, backpack);
  assert.equal(game.buyItem(hero.id, shard.id), false);
  assert.equal(hero.gold, gold - 1400);
});

for (const team of teams) {
  test(`${team} receives both courier items and absorbs Shard even when no active or backpack slot is free`, () => {
    const game = setup('multiplayer');
    const { state } = game;
    const hero = state.entities[team + 'Hero'];
    const sign = team === 'radiant' ? -1 : 1;
    const base = worldToLane(hero.x, hero.y).along;
    for (let i = 0; i < hero.inventory.length + hero.backpack.length; i++) assert.ok(game.buyItem(hero.id, 'iron_branch'));
    place(game, hero, base - sign * 160);
    assert.ok(game.buyItem(hero.id, scepter.id));
    assert.ok(game.buyItem(hero.id, shard.id));
    assert.equal(hero.hasAghsShard, false);
    assert.equal(game.sellItem(hero.id, 1, 'stash'), false);
    assert.equal(game.buyItem(hero.id, shard.id), false);
    assert.ok(game.commandCourierDeliver(team));
    assert.equal(game.buyItem(hero.id, shard.id), false);
    game.update(1);
    assert.equal(hero.hasAghsShard, true);
    assert.equal(getSoulLimit(hero), 20);
    assert.equal(state.couriers[team].cargo[0].id, scepter.id);
    assert.ok(game.sellItem(hero.id, 0));
    assert.ok(game.commandCourierDeliver(team));
    game.update(2);
    assert.equal(hero.inventory[0].id, scepter.id);
    assert.equal(getSoulLimit(hero), 25);
    assert.equal(state.couriers[team].cargo.length, 0);
  });
}

test('Shard reduces cooldown only on enemy hero hits and applies 12% slow per active stack', () => {
  const game = setup();
  const { hero, entities, units } = game.state;
  const enemy = entities.direHero;
  assert.ok(game.buyItem(hero.id, shard.id));
  place(game, hero, 0);
  place(game, enemy, 105);
  enemy.hp = enemy.maxHp = 1e6;
  hero.abilities.raze = 1;
  const cast = () => {
    hero.abilityCooldowns.Q = 0;
    hero.mana = hero.maxMana;
    assert.ok(game.castAbility(hero.id, 'Q'));
    game.update(getAbilityStats(hero, 'Q').castPoint);
  };
  for (let i = 1; i <= 3; i++) {
    cast();
    assert.equal(hero.abilityCooldowns.Q, 8);
    assert.equal(enemy.modifiers.razeStack.stacks, i);
    near(enemy.modifiers.razeStack.slow, i * .12);
    near(getMoveSpeed(enemy), enemy.moveSpeed * (1 - i * .12));
  }
  place(game, enemy, -130);
  const creep = createUnit('shard-creep', 'creep', 'dire', laneToWorld(105), { maxHp: 1e6, moveSpeed: 325 });
  units.push(creep);
  cast();
  assert.equal(hero.abilityCooldowns.Q, 10);
  near(creep.modifiers.razeStack.slow, .12);
  for (const unit of [enemy, creep]) {
    unit.modifiers.razeStack = { stacks: 12, slow: 12 * .12, remaining: 7 };
    unit.modifiers.blood_grenade = { slow: ITEMS.blood_grenade.slow };
    unit.modifiers.requiemSlow = { slow: .25 };
    assert.equal(getMoveSpeed(unit), 100);
  }
});
