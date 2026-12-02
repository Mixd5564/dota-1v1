import assert from 'node:assert/strict';
import test from 'node:test';
import { createLaneMatch } from './laneMatch.js';
import { getElevation, laneToWorld } from '../src/engine/map.js';

function setup(random = () => 0.9) {
  const engine = createLaneMatch({ random, botEnabled: false });
  return { ...engine, ...engine.state.entities };
}

function setupInHeroRange(random) {
  const game = setup(random);
  Object.assign(game.radiantHero, laneToWorld(-50));
  game.state.wards.push({ ...laneToWorld(210), team: 'radiant', expiresAt: 180 });
  game.issueStopCommand();
  return game;
}

test('T1 range leaves its own upper step and the entire river safe', () => {
  const { state, radiantHero, radiantT1, direT1, direHero } = setup();
  const { riverHalfWidth, rampDepth } = state.map;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (const [side, tower] of [[-1, radiantT1], [1, direT1]]) {
    assert.ok(distance(tower, laneToWorld(0)) > tower.attackRange);
    // The perpendicular projection is the closest point on the entire river strip.
    assert.ok(distance(tower, laneToWorld(side * riverHalfWidth)) > tower.attackRange);
    const upperStep = riverHalfWidth + rampDepth;
    assert.ok(distance(tower, laneToWorld(-side * upperStep)) > tower.attackRange);
    assert.ok(distance(tower, laneToWorld(side * upperStep)) > tower.attackRange);
    assert.ok(radiantHero.attackRange < tower.attackRange);
  }
  assert.ok(distance(direHero, direT1) > direHero.radius + direT1.radius);
});

test('attacks on command and applies armor on projectile impact', () => {
  const game = setupInHeroRange();
  const { direHero, radiantHero, state } = game;
  direHero.hpRegen = 0;
  direHero.modifiers.magicShield = { remaining: 5, magicResistance: .9 };
  assert.equal(game.getEnemyAt(direHero.x, direHero.y), direHero);
  game.issueAttackCommand(direHero.id);
  game.update(0.2);
  assert.ok(radiantHero.windupRemaining > 0);
  assert.equal(state.projectiles.length, 0);
  game.update(0.2);
  assert.equal(state.projectiles[0]?.targetId, direHero.id);
  assert.equal(direHero.hp, direHero.maxHp);
  game.update(0.5);
  const damage = 52 * (1 - 0.12 / 1.12);
  assert.ok(Math.abs(direHero.hp - (direHero.maxHp - damage)) < 1e-8);
  assert.equal(state.combatTexts[0]?.text, '-46');
});

test('S and ground orders cancel the windup without consuming cooldown', () => {
  for (const cancel of [
    (game) => game.issueStopCommand(),
    (game) => game.issueMoveCommand(400, 1900),
  ]) {
    const game = setupInHeroRange();
    game.issueAttackCommand(game.direHero.id);
    game.update(0.2);
    assert.ok(game.radiantHero.windupRemaining > 0);
    cancel(game);
    assert.equal(game.radiantHero.windupRemaining, null);
    assert.equal(game.radiantHero.attackTargetId, null);
    game.update(0.4);
    assert.equal(game.state.projectiles.length, 0);
    assert.equal(game.radiantHero.cooldownRemaining, 0);
    assert.equal(game.direHero.hp, game.direHero.maxHp);
  }
});

test('launches consecutive attacks at the configured interval', () => {
  const game = setupInHeroRange();
  game.issueAttackCommand(game.direHero.id);
  const shots = [];
  for (let i = 1; i < 300; i++) {
    const count = game.state.projectiles.length;
    game.update(1 / 120);
    if (game.state.projectiles.length > count) shots.push(i / 120);
  }
  assert.equal(shots.length, 2);
  assert.ok(Math.abs(shots[1] - shots[0] - game.radiantHero.attackCooldown) <= 1 / 120);
});

test('a low-ground shot records the 25% miss roll at launch', () => {
  for (const [roll, miss] of [[0.249, true], [0.25, false]]) {
    let rolls = 0;
    const game = setupInHeroRange(() => { rolls++; return roll; });
    const { radiantHero, direHero, state } = game;
    assert.equal(getElevation(radiantHero.x, radiantHero.y), 0);
    assert.equal(getElevation(direHero.x, direHero.y), 1);
    game.issueAttackCommand(direHero.id);
    game.update(0.5);
    const projectile = state.projectiles.find(({ team }) => team === 'radiant');
    assert.equal(projectile?.isMiss, miss);
    assert.equal(rolls, 1);
    game.update(0.5);
    assert.equal(direHero.hp === direHero.maxHp, miss);
    assert.equal(state.combatTexts.some(({ text }) => text === 'MISS'), miss);
  }
});

test('chases to attack range and attack-move resumes its waypoint after a kill', () => {
  const chase = setup();
  chase.state.wards.push({ ...laneToWorld(600), team: 'radiant', expiresAt: 180 });
  chase.issueAttackCommand(chase.direT1.id);
  chase.update(4.5);
  const { radiantHero: hero, direT1: tower } = chase;
  assert.ok(Math.abs(Math.hypot(hero.x - tower.x, hero.y - tower.y) - hero.attackRange) < 1e-8);
  assert.ok(chase.state.projectiles.some(({ targetId }) => targetId === tower.id));

  const game = setupInHeroRange();
  const waypoint = laneToWorld(-430);
  game.direHero.hp = 1;
  const start = { x: game.radiantHero.x, y: game.radiantHero.y };
  game.issueAttackMoveCommand(waypoint.x, waypoint.y);
  game.update(0.2);
  assert.equal(game.radiantHero.attackTargetId, game.direHero.id);
  assert.deepEqual({ x: game.radiantHero.x, y: game.radiantHero.y }, start);
  game.update(3.2);
  assert.equal(game.direHero.alive, false);
  assert.equal(game.radiantHero.x, waypoint.x);
  assert.equal(game.radiantHero.y, waypoint.y);
});

test('T1 holds aggro against a closer enemy and releases targets out of range', () => {
  const game = setup();
  const { direT1, radiantT1, radiantHero, state } = game;
  Object.assign(radiantHero, laneToWorld(300));
  game.issueStopCommand();
  game.update(0.25);
  assert.equal(direT1.attackTargetId, radiantHero.id);
  assert.ok(state.projectiles.some(({ targetId }) => targetId === radiantHero.id));

  Object.assign(radiantT1, laneToWorld(350));
  radiantT1.attackTargetId = direT1.id;
  game.update(0.25);
  assert.equal(direT1.attackTargetId, radiantHero.id);
  Object.assign(radiantHero, laneToWorld(150));
  game.issueStopCommand();
  game.update(0.6);
  assert.equal(direT1.attackTargetId, radiantT1.id);
  assert.ok(radiantHero.hp < radiantHero.maxHp);
});

test('tower damage kills the player, then the fountain restores health at base', () => {
  const game = setup();
  const { radiantHero: hero } = game;
  Object.assign(hero, laneToWorld(300), { hp: 1 });
  game.issueStopCommand();
  for (let i = 0; i < 240 && hero.alive; i++) game.update(1 / 120);
  assert.equal(hero.alive, false);
  assert.equal(hero.hp, 0);
  assert.equal(hero.respawnTimer, 4);
  game.issueMoveCommand(500, 500);
  game.update(3.99);
  assert.equal(hero.alive, false);
  game.update(0.01);
  assert.equal(hero.alive, true);
  assert.equal(hero.hp, hero.maxHp);
  const [base] = game.state.map.bases;
  assert.deepEqual([hero.x, hero.y, hero.targetX, hero.targetY], [base.x, base.y, base.x, base.y]);
  hero.hp = 400;
  hero.mana = 200;
  game.update(0.5);
  assert.ok(Math.abs(hero.hp - 415.75) < 1e-8);
  assert.ok(Math.abs(hero.mana - 209.4) < 1e-8);
});

test('Dire hero respawns at its base and destroyed towers stay down', () => {
  const game = setupInHeroRange();
  const { direHero, direT1 } = game;
  direHero.hp = 1;
  game.issueAttackCommand(direHero.id);
  game.update(1);
  assert.equal(direHero.alive, false);
  assert.equal(game.getEnemyAt(direHero.x, direHero.y), undefined);
  game.update(4);
  const [, base] = game.state.map.bases;
  assert.deepEqual([direHero.x, direHero.y, direHero.hp], [base.x, base.y, direHero.maxHp]);
  direT1.hp = 0;
  game.update(0.01);
  assert.equal(direT1.alive, false);
  assert.equal(direT1.respawnTimer, 0);
});
