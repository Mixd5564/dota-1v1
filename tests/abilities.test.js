import assert from 'node:assert/strict';
import test from 'node:test';
import { ABILITY_KEYS, getAbilityStats, soulDamage } from '../src/engine/abilities.js';
import { createLaneMatch } from './laneMatch.js';
import { getEffectiveArmor, getMoveSpeed } from '../src/engine/modifiers.js';

function setup(withCreeps = false) {
  const engine = createLaneMatch({ random: () => 0.9, botEnabled: false });
  if (withCreeps) engine.update(1);
  else engine.state.nextWaveAt = Infinity;
  const { radiantHero: hero, direHero: rival, direT1: tower } = engine.state.entities;
  Object.assign(hero, { x: 1200, y: 1200, angle: 0 });
  Object.assign(rival, { x: 1380, y: 1200, hpRegen: 0 });
  engine.issueStopCommand();
  return { engine, hero, rival, tower };
}

function cast(engine, hero, slot, time = 0.55) {
  assert.equal(engine.castAbility(hero.id, slot), true);
  engine.update(time);
  assert.equal(hero.casting, null);
}

test('Q/W/E share an upgrade and use independent cooldowns and cast centers', () => {
  const { engine, hero, rival } = setup();
  assert.equal(engine.castAbility(hero.id, 'Q'), false);
  assert.equal(rival.skillPoints, 1);
  assert.equal(engine.levelUpAbility(hero.id, 'raze'), true);
  assert.equal(engine.levelUpAbility(hero.id, 'raze'), false);
  for (const slot of ['Q', 'W', 'E']) assert.equal(getAbilityStats(hero, slot).rank, 1);
  assert.equal(engine.castAbility(hero.id, 'Q'), true);
  engine.update(0.54);
  assert.equal(hero.mana, 280);
  assert.equal(engine.state.razeBursts.length, 0);
  engine.update(0.01);
  assert.deepEqual(hero.abilityCooldowns, { Q: 10, W: 0, E: 0, D: 0, R: 0 });
  assert.equal(engine.state.razeBursts[0].x, 1305);
  assert.equal(engine.state.razeBursts[0].radius, 80);
  assert.equal(engine.castAbility(hero.id, 'Q'), false);
  cast(engine, hero, 'W');
  assert.equal(engine.state.razeBursts.at(-1).x, 1430);
  cast(engine, hero, 'E');
  assert.equal(engine.state.razeBursts.at(-1).x, 1555);
  assert.ok(hero.abilityCooldowns.Q < hero.abilityCooldowns.W);
  assert.ok(hero.abilityCooldowns.W < hero.abilityCooldowns.E);
});

test('all three razes hit at 80 px and miss just outside their actual centers', () => {
  for (const [slot, distance] of [['Q', 105], ['W', 230], ['E', 355]]) {
    for (const offset of [80, 80.01]) {
      const { engine, hero, rival } = setup();
      engine.levelUpAbility(hero.id, 'raze');
      Object.assign(rival, { x: hero.x + distance, y: hero.y + offset });
      cast(engine, hero, slot);
      assert.equal(rival.hp, offset === 80 ? rival.maxHp - 90 * .734 : rival.maxHp);
      assert.equal(engine.state.razeBursts[0].x, hero.x + distance);
    }
  }
});

test('raze scales with existing stacks, applies resistance, and refreshes its capped slow', () => {
  const { engine, hero, rival } = setup();
  engine.levelUpAbility(hero.id, 'raze');
  cast(engine, hero, 'Q');
  assert.ok(Math.abs(rival.hp - (600 - 90 * .734)) < 1e-8);
  assert.equal(rival.modifiers.razeStack.stacks, 1);
  cast(engine, hero, 'W');
  assert.ok(Math.abs(rival.hp - (600 - (90 + 140) * .734)) < 1e-8);
  assert.equal(getMoveSpeed(rival), rival.moveSpeed * 0.8);
  rival.x = 1510;
  cast(engine, hero, 'E');
  assert.ok(Math.abs(rival.hp - (600 - (90 + 140 + 190) * .734)) < 1e-8);
  assert.equal(rival.modifiers.razeStack.remaining, 7);
  assert.equal(getMoveSpeed(rival), rival.moveSpeed * 0.7);
  engine.update(6.99);
  assert.equal(rival.modifiers.razeStack.stacks, 3);
  engine.update(0.01);
  assert.equal(rival.modifiers.razeStack, undefined);
});

test('stop cancels raze and Requiem; move and attack orders also cancel without payment', () => {
  for (const slot of ['Q', 'R']) {
    for (const cancel of [
      ({ engine }) => engine.issueStopCommand(),
      ({ engine }) => engine.issueMoveCommand(1160, 1250),
      ({ engine, rival }) => engine.issueAttackCommand(rival.id),
    ]) {
      const game = setup();
      const { engine, hero } = game;
      hero.level = 6;
      engine.levelUpAbility(hero.id, slot === 'R' ? 'requiem' : 'raze');
      assert.equal(engine.castAbility(hero.id, slot), true);
      engine.update(0.4);
      assert.ok(hero.casting);
      cancel(game);
      assert.equal(hero.casting, null);
      engine.update(1.7);
      assert.equal(hero.mana, hero.maxMana);
      assert.equal(hero.abilityCooldowns[slot], 0);
      assert.equal(engine.state.razeBursts.length, 0);
      assert.equal(engine.state.soulWaves.length, 0);
    }
  }
});

test('Requiem upgrades unlock at 6/12/18 and reject every intervening level', () => {
  const { engine, hero } = setup();
  hero.skillPoints = 4;
  for (let level = 1; level <= 30; level++) {
    hero.level = level;
    const unlocked = [6, 12, 18].includes(level);
    assert.equal(engine.levelUpAbility(hero.id, 'requiem'), unlocked, `hero level ${level}`);
    assert.equal(hero.abilities.requiem, level < 6 ? 0 : level < 12 ? 1 : level < 18 ? 2 : 3);
  }
  assert.equal(hero.skillPoints, 1);
});

test('innate souls accrue from spell last-hits and denies at level one and drop on death', () => {
  const { engine, hero } = setup(true);
  assert.equal(engine.levelUpAbility(hero.id, 'necromastery'), false);
  assert.equal(hero.skillPoints, 1);
  engine.levelUpAbility(hero.id, 'raze');
  const enemy = engine.state.entities['dire-1-0'];
  Object.assign(enemy, { x: 1315, y: 1200, hp: 1, moveSpeed: 0 });
  cast(engine, hero, 'Q');
  assert.ok(Math.abs(hero.gold - (638 + engine.state.matchTime * 1.5)) < 1e-7);
  assert.deepEqual([hero.lastHits, hero.souls], [1, 1]);

  const ally = engine.state.entities['radiant-1-0'];
  Object.assign(ally, { x: 1260, y: 1200, hp: 1, moveSpeed: 0 });
  engine.issueAttackCommand(ally.id, true);
  engine.update(0.36);
  assert.equal(engine.state.projectiles.find((shot) => shot.targetId === ally.id)?.damage, 53);
  engine.update(0.2);
  assert.deepEqual([hero.denies, hero.souls, soulDamage(hero)], [1, 2, 2]);
  for (const [level, damage] of [[2, 2], [3, 4], [5, 4], [6, 6], [8, 6], [9, 8], [10, 8]]) {
    hero.level = level;
    assert.equal(soulDamage(hero), damage);
  }
  hero.souls = 9;
  hero.hp = 0;
  engine.update(0.01);
  assert.equal(hero.souls, 6);
});

test('Requiem emits one wave per soul; each hits once, stacks across waves, and skips T1', () => {
  const { engine, hero, rival, tower } = setup();
  hero.level = 6;
  hero.souls = 3;
  engine.levelUpAbility(hero.id, 'requiem');
  Object.assign(rival, { x: 1210, y: 1200 });
  Object.assign(tower, { x: 1212, y: 1200 });
  const towerHp = tower.hp;
  rival.modifiers.resistance = { remaining: 15, magicResistance: .2 };
  cast(engine, hero, 'R', 1.67);
  assert.equal(hero.mana, 130);
  assert.equal(hero.abilityCooldowns.R, 90);
  assert.equal(engine.state.soulWaves.length, 3);
  assert.equal(rival.hp, 600);
  engine.update(0.1);
  assert.ok(Math.abs(rival.hp - (600 - 3 * 80 * .734 * .8)) < 1e-8);
  assert.equal(getMoveSpeed(rival), rival.moveSpeed * 0.75);
  for (const wave of engine.state.soulWaves) assert.deepEqual([...wave.hitIds], [rival.id]);
  engine.update(1.2);
  assert.ok(Math.abs(rival.hp - (600 - 3 * 80 * .734 * .8)) < 1e-8);
  assert.equal(tower.hp, towerHp);
  assert.equal(engine.state.soulWaves.length, 0);
  engine.update(1.3);
  assert.equal(rival.modifiers.requiemSlow, undefined);
});

test('a hero kill grants three innate souls up to the cap, and raze cannot damage T1', () => {
  for (const [before, after] of [[0, 3], [19, 20]]) {
    const { engine, hero, rival, tower } = setup();
    engine.levelUpAbility(hero.id, 'raze');
    hero.souls = before;
    Object.assign(tower, { x: 1315, y: 1200 });
    rival.hp = 1;
    cast(engine, hero, 'Q');
    assert.equal(rival.alive, false);
    assert.equal(tower.hp, tower.maxHp);
    assert.equal(hero.souls, after);
  }
});

test('basic abilities unlock at 1/3/5/7 and rejected upgrades preserve points', () => {
  for (let level = 1; level <= 10; level++) {
    const { engine, hero } = setup();
    hero.level = level;
    hero.skillPoints = 15;
    const cap = Math.min(4, Math.ceil(level / 2));
    for (const key of ['raze', 'presence', 'feast']) {
      for (let i = 0; i < cap; i++) assert.equal(engine.levelUpAbility(hero.id, key), true);
      const points = hero.skillPoints;
      assert.equal(engine.levelUpAbility(hero.id, key), false);
      assert.equal(hero.abilities[key], cap);
      assert.equal(hero.skillPoints, points);
    }
    assert.deepEqual(engine.consumeSoundEvents().map(({ id }) => id),
      Array.from({ length: 3 }, () => [...Array(cap).fill('ability_level'), 'error']).flat());
  }
});

test('Presence reduces armor on nearby enemies and needs a talent to affect towers', () => {
  const { engine, hero, rival, tower } = setup(true);
  const { state } = engine;
  const enemy = state.entities['dire-1-0'];
  const ally = state.entities['radiant-1-0'];
  Object.assign(rival, { x: hero.x + 480, y: hero.y });
  Object.assign(enemy, { x: hero.x, y: hero.y + 480 });
  Object.assign(ally, { x: hero.x, y: hero.y });
  Object.assign(tower, { x: hero.x + 20, y: hero.y });
  assert.equal(getEffectiveArmor(state, rival), rival.armor);

  hero.level = 7;
  hero.skillPoints = 5;
  for (const reduction of [4, 5, 6, 7]) {
    assert.equal(engine.levelUpAbility(hero.id, ABILITY_KEYS.P), true);
    assert.equal(getAbilityStats(hero, 'P').armorReduction, reduction);
    assert.equal(getEffectiveArmor(state, rival), rival.armor - reduction);
    assert.equal(getEffectiveArmor(state, enemy), enemy.armor - reduction);
  }
  assert.equal(engine.levelUpAbility(hero.id, ABILITY_KEYS.P), false);
  assert.equal(engine.castAbility(hero.id, 'P'), false);
  assert.equal(getEffectiveArmor(state, tower), tower.armor);
  assert.equal(getEffectiveArmor(state, ally), ally.armor);

  engine.levelUpAbility(rival.id, ABILITY_KEYS.P);
  assert.equal(getEffectiveArmor(state, hero), -2);
  assert.equal(getEffectiveArmor(state, rival), -5);
  rival.x += 0.01;
  assert.equal(getEffectiveArmor(state, hero), hero.armor);
  assert.equal(getEffectiveArmor(state, rival), rival.armor);
  hero.hp = 0;
  engine.update(0.01);
  assert.equal(getEffectiveArmor(state, enemy), enemy.armor);
});

test('negative armor from Presence increases actual autoattack damage above its raw damage', () => {
  const hits = [];
  for (const withAura of [false, true]) {
    const { engine, hero, rival } = setup();
    if (withAura) engine.levelUpAbility(hero.id, ABILITY_KEYS.P);
    engine.issueAttackCommand(rival.id);
    engine.update(0.65);
    hits.push(rival.maxHp - rival.hp);
    const armor = withAura ? -2 : 2;
    const scaled = 0.06 * armor;
    assert.ok(Math.abs(hits.at(-1) - hero.attackDamage * (1 - scaled / (1 + Math.abs(scaled)))) < 1e-8);
  }
  assert.ok(hits[0] < 52 && hits[1] > 52);
});

test('Requiem without souls emits one wave, and insufficient mana rejects a cast', () => {
  const { engine, hero } = setup();
  hero.level = 6;
  engine.levelUpAbility(hero.id, 'requiem');
  hero.mana = 149;
  assert.equal(engine.castAbility(hero.id, 'R'), false);
  assert.equal(hero.abilityCooldowns.R, 0);
  hero.mana = 280;
  cast(engine, hero, 'R', 1.67);
  assert.equal(engine.state.soulWaves.length, 1);
});
