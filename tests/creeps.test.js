import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { createEngine } from '../src/engine/engine.js';
import { getElevation, laneToWorld } from '../src/engine/map.js';
import { getMoveSpeed, toWorldSpeed } from '../src/engine/modifiers.js';

function setup() {
  const engine = createLaneMatch({ random: () => 0.9, botEnabled: false });
  engine.update(1);
  return { ...engine, ...engine.state.entities };
}

function placeHero(game, along) {
  Object.assign(game.state.hero, laneToWorld(along));
  game.issueStopCommand();
}

test('waves spawn together at 0s and every 30s with three melee and one ranged per side', () => {
  const game = createEngine({ botEnabled: false, skipPrematch: true });
  for (const [team, side] of [['radiant', -1], ['dire', 1]]) {
    const creeps = game.state.creeps.filter((creep) => creep.team === team);
    assert.deepEqual(creeps.map(({ kind }) => kind), ['melee', 'melee', 'melee', 'ranged']);
    for (const creep of creeps) assert.ok(side * (creep.x - creep.y) > 600 * Math.SQRT2);
  }
  game.update(29.99);
  assert.equal(game.state.waveCount, 1);
  game.update(0.01);
  assert.equal(game.state.waveCount, 2);
  assert.equal(game.state.creeps.filter(({ id }) => id.includes('-2-')).length, 8);
});

test('opposing waves exchange damage on the river; overlapping creeps separate', () => {
  const game = setup();
  const { creeps, map } = game.state;
  game.update(map.creepSpawnDistance / toWorldSpeed(getMoveSpeed(creeps[0])) + 0.4);
  for (const team of ['radiant', 'dire']) {
    assert.ok(game.state.creeps.some((creep) => creep.team === team
      && getElevation(creep.x, creep.y) === 0 && creep.hp < creep.maxHp
      && game.state.entities[creep.attackTargetId]?.type === 'creep'));
  }
  let sawRangedShot = false;
  for (let i = 0; i < 20; i++) {
    game.update(0.05);
    sawRangedShot ||= game.state.projectiles.some((shot) => game.state.entities[shot.attackerId]?.kind === 'ranged');
  }
  assert.ok(sawRangedShot);

  const [a, b] = game.state.creeps;
  Object.assign(a, laneToWorld(0), { moveSpeed: 0 });
  Object.assign(b, laneToWorld(0), { moveSpeed: 0 });
  game.update(0.2);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 20);
});

test('last-hit gold and XP arrive on impact and crossing the threshold increases stats', () => {
  const game = setup();
  const hero = game.radiantHero;
  const target = game['dire-1-0'];
  placeHero(game, -100);
  Object.assign(hero, { xp: 200, xpToNext: 40, hp: 500 });
  Object.assign(target, laneToWorld(25), { hp: 1, moveSpeed: 0 });
  game.issueAttackCommand(target.id);
  game.update(0.4);
  assert.ok(game.state.projectiles.some((shot) => shot.targetId === target.id));
  assert.ok(Math.abs(hero.gold - (600 + game.state.matchTime * 1.5)) < 1e-7);
  game.update(0.2);
  assert.equal(game.state.entities[target.id], undefined);
  assert.ok(Math.abs(hero.gold - (638 + game.state.matchTime * 1.5)) < 1e-7);
  assert.deepEqual([hero.lastHits, hero.xp, hero.level, hero.xpToNext], [1, 257, 2, 383]);
  assert.deepEqual([hero.maxHp, hero.attackDamage, hero.armor], [665, 56, 2.5]);
  assert.ok(hero.hp > 565 && hero.hp < 566.1);
  assert.deepEqual([hero.mana, hero.maxMana, hero.manaRegen, hero.hpRegen, hero.skillPoints], [315, 315, 2.3, 1.8, 2]);
  assert.ok(game.state.combatTexts.some(({ text, kind }) => text === '+38' && kind === 'gold'));
  assert.ok(game.state.combatTexts.some(({ text }) => text === 'LEVEL UP!'));
});

test('deny requires an allied creep below half HP and awards the opposing hero half XP', () => {
  const game = setup();
  const target = game['radiant-1-3'];
  placeHero(game, -100);
  Object.assign(target, laneToWorld(-30), { hp: target.maxHp / 2, moveSpeed: 0 });
  assert.equal(game.getTargetAt(target.x, target.y), undefined);
  assert.equal(game.getTargetAt(target.x, target.y, true), target);
  game.issueAttackCommand(target.id, true);
  assert.equal(game.radiantHero.attackTargetId, null);
  target.hp = 1;
  game.issueAttackCommand(target.id);
  assert.equal(game.radiantHero.attackTargetId, null);
  game.issueAttackCommand(target.id, true);
  game.update(0.6);
  assert.equal(target.alive, false);
  assert.ok(Math.abs(game.radiantHero.gold - (600 + game.state.matchTime * 1.5)) < 1e-7);
  assert.deepEqual([game.radiantHero.denies, game.radiantHero.xp], [1, 0]);
  assert.equal(game.direHero.xp, 34.5);
  assert.ok(game.state.combatTexts.some(({ text, kind }) => text === '!' && kind === 'deny'));
});

test('tower kills grant nearby XP without last-hit credit and respect the XP radius', () => {
  const game = setup();
  placeHero(game, 0);
  const close = game['dire-1-3'];
  Object.assign(close, laneToWorld(-550), { hp: 1, moveSpeed: 0 });
  game.update(0.5);
  assert.equal(close.alive, false);
  assert.ok(Math.abs(game.radiantHero.gold - (600 + game.state.matchTime * 1.5)) < 1e-7);
  assert.deepEqual([game.radiantHero.xp, game.radiantHero.lastHits], [69, 0]);

  placeHero(game, 251);
  const far = game['dire-1-0'];
  Object.assign(far, laneToWorld(-550), { hp: 1, moveSpeed: 0 });
  game.update(1.2);
  assert.equal(far.alive, false);
  assert.equal(game.radiantHero.xp, 69);
});

test('hero attack orders pull nearby enemy creeps for 2.3s with a 3s cooldown', () => {
  const game = setup();
  const creep = game['dire-1-0'];
  const closer = game['radiant-1-0'];
  placeHero(game, -230);
  Object.assign(creep, laneToWorld(-30), { moveSpeed: 0 });
  Object.assign(closer, laneToWorld(-10), { moveSpeed: 0, attackRange: 0 });
  const attackHero = () => {
    game.issueAttackCommand(game.direHero.id);
    game.issueStopCommand();
  };
  game.update(0.01);
  assert.equal(creep.attackTargetId, closer.id);
  attackHero();
  assert.equal(creep.attackTargetId, game.radiantHero.id);
  assert.equal(game['dire-1-1'].aggroTargetId, null);
  game.update(1);
  attackHero();
  game.update(1.29);
  assert.equal(creep.attackTargetId, game.radiantHero.id);
  game.update(0.02);
  assert.equal(creep.attackTargetId, closer.id);
  attackHero();
  assert.equal(creep.attackTargetId, closer.id);
  game.update(0.69);
  attackHero();
  assert.equal(creep.attackTargetId, game.radiantHero.id);
});

test('T1 prefers an attacking unit and an initial allied-hero defense beats that priority', () => {
  const game = setup();
  placeHero(game, 260);
  const closer = game['radiant-1-0'];
  Object.assign(closer, laneToWorld(500), { moveSpeed: 0 });
  game.issueAttackCommand(game.direT1.id);
  game.update(0.01);
  assert.equal(game.direT1.attackTargetId, game.radiantHero.id);

  Object.assign(game.direHero, laneToWorld(320));
  game.issueAttackCommand(game.direHero.id);
  closer.attackTargetId = game.direT1.id;
  game.direT1.attackTargetId = null;
  game.update(0.01);
  assert.equal(game.direT1.attackTargetId, game.radiantHero.id);
});

test('T1 prefers creeps, defends a hero on the attack order, and drops aggro on a full-HP ally click', () => {
  const game = setup();
  placeHero(game, 550);
  Object.assign(game.direHero, laneToWorld(690));
  const nearest = game['radiant-1-0'];
  const full = game['radiant-1-1'];
  Object.assign(nearest, laneToWorld(500), { moveSpeed: 0 });
  Object.assign(full, laneToWorld(320), { moveSpeed: 0 });
  game.update(0.01);
  assert.equal(game.direT1.attackTargetId, nearest.id);
  game.issueAttackCommand(game.direHero.id);
  assert.equal(game.direT1.attackTargetId, game.radiantHero.id);
  game.update(0.4);
  assert.equal(game.direT1.attackTargetId, game.radiantHero.id);
  assert.equal(full.hp, full.maxHp);
  game.issueAttackCommand(full.id);
  assert.equal(game.direT1.attackTargetId, game.radiantHero.id);
  game.issueAttackCommand(full.id, true);
  assert.equal(game.direT1.attackTargetId, nearest.id);
  assert.equal(game.radiantHero.attackTargetId, null);
  assert.equal(game.radiantHero.denies, 0);
});
