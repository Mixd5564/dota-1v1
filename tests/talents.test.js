import assert from 'node:assert/strict';
import test from 'node:test';
import { gainSouls, getAbilityStats, soulDamage } from '../src/engine/abilities.js';
import { LEVEL_THRESHOLDS } from '../src/engine/config.js';
import { updateWaves } from '../src/engine/creeps.js';
import { createLaneMatch } from './laneMatch.js';
import { getArmorReduction, getAttackDamage, physicalDamage } from '../src/engine/modifiers.js';
import { grantXp } from '../src/engine/progression.js';
import { getSoulLimit, TALENT_TIERS } from '../src/engine/talents.js';
import { UI_LABELS } from '../src/ui/labels.js';

function setup(options = {}) {
  const game = createLaneMatch({ mode: 'sandbox', botEnabled: false, random: () => .9, ...options });
  const { state, state: { hero, entities: { direHero: rival } } } = game;
  state.nextWaveAt = Infinity;
  Object.assign(hero, { x: 1200, y: 1200, angle: 0 });
  Object.assign(rival, { x: 1305, y: 1200, hpRegen: 0 });
  game.issueStopCommand();
  game.issueStopCommand(rival.id);
  return { game, state, hero, rival };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-7, `Expected ${expected}, got ${actual}`);
}

function choose(game, hero, level, side) {
  assert.ok(game.learnTalent(hero.id, level, side));
}

test('all four tiers open on schedule and the level 30 pool covers all spells and eight talents', () => {
  const { game, hero, state } = setup();
  for (const { level, extraLevel } of TALENT_TIERS) {
    grantXp(state, hero, LEVEL_THRESHOLDS[level - 2] - hero.xp);
    assert.equal(game.learnTalent(hero.id, level, 'left'), false);
    grantXp(state, hero, LEVEL_THRESHOLDS[level - 1] - hero.xp);
    const points = hero.skillPoints;
    choose(game, hero, level, 'left');
    assert.equal(hero.skillPoints, points - 1);
    assert.equal(game.learnTalent(hero.id, level, 'left'), false);
    assert.equal(game.learnTalent(hero.id, level, 'right'), false, String(extraLevel));
  }
  for (const { level, extraLevel } of TALENT_TIERS) {
    grantXp(state, hero, LEVEL_THRESHOLDS[extraLevel - 2] - hero.xp);
    assert.equal(game.learnTalent(hero.id, level, 'right'), false);
    grantXp(state, hero, LEVEL_THRESHOLDS[extraLevel - 1] - hero.xp);
    choose(game, hero, level, 'right');
  }
  for (const [ability, ranks] of [['raze', 4], ['feast', 4], ['presence', 4], ['requiem', 3]]) {
    for (let rank = 0; rank < ranks; rank++) assert.ok(game.levelUpAbility(hero.id, ability));
  }
  assert.equal(hero.level, 30);
  assert.equal(Object.keys(hero.talents).length, 8);
  assert.equal(hero.skillPoints, 7);
  game.resetMatch();
  assert.deepEqual(state.hero.talents, {});
});

test(`${UI_LABELS.razeQ} gains 30 extra damage per existing stack`, () => {
  const { game, hero, rival } = setup();
  hero.level = 10;
  hero.skillPoints = 2;
  assert.ok(game.levelUpAbility(hero.id, 'raze'));
  choose(game, hero, 10, 'right');
  game.sandboxToggleWtf();
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(.55);
  near(rival.hp, 600 - 90 * .734);
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(.55);
  near(rival.hp, 600 - (90 + 90 + 80) * .734);
});

test('level 15 left adds 120 base damage to every Shadowraze and to actual hits', () => {
  const { game, hero, rival } = setup();
  hero.level = 15;
  hero.skillPoints = 2;
  assert.ok(game.levelUpAbility(hero.id, 'raze'));
  choose(game, hero, 15, 'left');
  for (const slot of ['Q', 'W', 'E']) assert.equal(getAbilityStats(hero, slot).damage, 210);
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(.55);
  near(rival.maxHp - rival.hp, 210 * .734);
});

test('Feast speed talent applies only while active and adds to Agility Treads', () => {
  const { game, hero } = setup();
  hero.level = 10;
  hero.skillPoints = 2;
  choose(game, hero, 10, 'left');
  assert.ok(game.levelUpAbility(hero.id, 'feast'));
  game.sandboxAddGold(2000);
  assert.ok(game.buyItem(hero.id, 'power_treads'));
  game.useItem(hero.id, 0);
  game.useItem(hero.id, 0);
  assert.equal(getAbilityStats(hero, 'D').attackSpeed, 70);
  hero.souls = 5;
  assert.ok(game.castAbility(hero.id, 'D'));
  near(hero.attackCooldown, 180 / 252);
  game.sellItem(hero.id, 0);
  near(hero.attackCooldown, 180 / 217);
  game.update(8);
  near(hero.attackCooldown, 180 / 147);
});

test(`${UI_LABELS.auraD} talent extends the aura to T1 and amplifies physical damage`, () => {
  const { game, state, hero, rival } = setup();
  hero.level = 15;
  hero.skillPoints = 2;
  game.levelUpAbility(hero.id, 'presence');
  const tower = state.entities.direT1;
  Object.assign(tower, { x: hero.x + 450, y: hero.y });
  assert.equal(getArmorReduction(state, rival), 4);
  assert.equal(getArmorReduction(state, tower), 0);
  const before = physicalDamage(state, tower, 100);
  choose(game, hero, 15, 'right');
  assert.equal(getArmorReduction(state, rival), 4);
  assert.equal(getArmorReduction(state, tower), 4);
  assert.ok(physicalDamage(state, tower, 100) > before);
  assert.equal(getAbilityStats(hero, 'P').affectsBuildings, true);
});

test(`${UI_LABELS.innate} talent grants two damage per soul without changing the cap`, () => {
  const { game, state, hero, rival } = setup();
  hero.level = 20;
  hero.skillPoints = 2;
  choose(game, hero, 20, 'right');
  rival.hp = 1;
  state.projectiles.push({ x: rival.x, y: rival.y, speed: 800, damage: 52, attackerId: hero.id, targetId: rival.id });
  game.update(1 / 120);
  assert.equal(hero.souls, 3);
  assert.equal(soulDamage(hero), 18);
  assert.equal(getSoulLimit(), 20);
  gainSouls(hero, 30);
  assert.equal(hero.souls, 20);
});

for (const talented of [false, true]) {
  test(`${UI_LABELS.ultR} keeps a fixed fear cap and extends the slow ${talented ? 'with' : 'without'} talent`, () => {
    for (const waves of [1, 6]) {
      const { game, hero, rival } = setup();
      hero.level = 20;
      hero.skillPoints = 2;
      game.levelUpAbility(hero.id, 'requiem');
      if (talented) choose(game, hero, 20, 'left');
      hero.souls = waves;
      rival.x = hero.x + 1;
      rival.mana = 280;
      game.levelUpAbility(rival.id, 'raze');
      assert.ok(game.castAbility(hero.id, 'R'));
      game.update(1.67);
      game.update(1 / 120);
      near(rival.modifiers.fear.remaining, waves === 1 ? .7 : 2.15);
      near(rival.modifiers.requiemSlow.duration, talented ? 3.5 : 2.5);
      const fountain = game.state.entities.direFountain;
      const distance = Math.hypot(rival.x - fountain.x, rival.y - fountain.y);
      assert.equal(game.castAbility(rival.id, 'Q'), false);
      assert.equal(game.issueTpToFountain(rival.id), false);
      game.issueMoveCommand(hero.x, hero.y, rival.id);
      game.issueAttackCommand(hero.id, false, rival.id);
      assert.equal(rival.attackTargetId, null);
      game.update(.1);
      assert.ok(Math.hypot(rival.x - fountain.x, rival.y - fountain.y) < distance);
      game.update(3);
      assert.equal(rival.modifiers.fear, undefined);
      assert.ok(game.castAbility(rival.id, 'Q'));
    }
  });
}

test(`${UI_LABELS.razeQ} deals full physical attack damage to heroes and creeps while preserving the attack timer`, () => {
  const { game, state, hero, rival } = setup();
  hero.level = 25;
  hero.skillPoints = 2;
  hero.souls = 11;
  game.levelUpAbility(hero.id, 'raze');
  choose(game, hero, 25, 'left');
  game.buyItem(hero.id, 'faerie_fire');
  state.nextWaveAt = 0;
  updateWaves(state, 0);
  state.nextWaveAt = Infinity;
  const creep = state.entities['dire-1-0'];
  rival.modifiers.magicShield = { remaining: 5, magicResistance: .2 };
  hero.cooldownRemaining = 1.5;
  assert.ok(game.castAbility(hero.id, 'Q'));
  game.update(.54);
  Object.assign(creep, { x: rival.x, y: rival.y });
  const attack = getAttackDamage(hero) + soulDamage(hero);
  game.update(.01);
  near(rival.hp, rival.maxHp - 90 * .734 * .8 - physicalDamage(state, rival, attack));
  near(creep.hp, creep.maxHp - 90 - physicalDamage(state, creep, attack));
  near(hero.cooldownRemaining, .95);
});

test('Feast cast-speed talent yields 50% cast speed during Feast for all Razes and Requiem', () => {
  for (const slot of ['Q', 'W', 'E', 'R']) {
    const { game, hero } = setup();
    hero.level = 25;
    hero.skillPoints = 4;
    game.levelUpAbility(hero.id, 'raze');
    game.levelUpAbility(hero.id, 'requiem');
    game.levelUpAbility(hero.id, 'feast');
    const before = getAbilityStats(hero, slot).castPoint;
    choose(game, hero, 25, 'right');
    near(getAbilityStats(hero, slot).castPoint, before);
    hero.mana = hero.maxMana = 400;
    hero.souls = 10;
    assert.ok(game.castAbility(hero.id, 'D'));
    assert.ok(game.castAbility(hero.id, slot));
    near(hero.casting.castPoint, before / 1.5);
    game.update(before / 1.5 - .01);
    assert.ok(hero.casting);
    game.update(.01);
    assert.equal(hero.casting, null);
    assert.ok(hero.abilityCooldowns[slot] > 0);
  }
});

for (const difficulty of ['easy', 'medium', 'hard']) {
  test(`the ${difficulty} bot picks four talents and completes the other branches at level 30`, () => {
    const { game, state, rival } = setup({ botEnabled: true, botDifficulty: difficulty });
    grantXp(state, rival, LEVEL_THRESHOLDS[24]);
    game.update(.01);
    assert.equal(Object.keys(rival.talents).length, 4);
    if (difficulty === 'hard') assert.ok(rival.talents.razeStackDamage && rival.talents.razeAttack);
    grantXp(state, rival, LEVEL_THRESHOLDS[29] - rival.xp);
    game.update(.5);
    assert.equal(Object.keys(rival.talents).length, 8);
  });
}
