import assert from 'node:assert/strict';
import test from 'node:test';
import { updateWaves } from '../src/engine/creeps.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';
import { distanceBetween } from '../src/engine/movement.js';

function setup(options) {
  const engine = createLaneMatch({ random: () => 0.9, ...options });
  const { state } = engine;
  state.nextWaveAt = Infinity;
  const { direHero: bot, radiantHero: player } = state.entities;
  Object.assign(player, laneToWorld(-1100));
  engine.issueStopCommand();
  return { ...engine, bot, player };
}

function placeCreeps(game, placements) {
  const { state } = game;
  state.nextWaveAt = 1;
  updateWaves(state, 1);
  state.nextWaveAt = Infinity;
  const remaining = placements.map(([id, along, hp]) => {
    const creep = state.entities[id];
    const position = laneToWorld(along);
    return Object.assign(creep, position, { hp, destination: position, moveSpeed: 0, attackDamage: 0 });
  });
  for (const creep of state.creeps) {
    if (!remaining.includes(creep)) delete state.entities[creep.id];
  }
  state.creeps = remaining;
  state.units = Object.values(state.entities);
  return remaining;
}

test('Dire prioritizes Raze and Feast and learns Requiem at 6/12/18', () => {
  const { bot, update } = setup();
  const build = {
    1: 'raze', 2: 'feast', 3: 'raze', 4: 'feast', 5: 'raze', 6: 'requiem',
    7: 'raze', 8: 'feast', 9: 'feast', 11: 'presence', 12: 'requiem', 13: 'presence', 14: 'presence',
    16: 'presence', 18: 'requiem',
  };
  const expected = { raze: 0, feast: 0, presence: 0, requiem: 0 };
  for (let level = 1; level <= 18; level++) {
    bot.level = level;
    if (level > 1) bot.skillPoints++;
    const skill = build[level];
    update(0.2);
    if (skill) expected[skill]++;
    assert.deepEqual(bot.abilities, expected);
    const talents = Number(level >= 10) + Number(level >= 15);
    assert.equal(Object.keys(bot.talents).length, talents);
    assert.equal(bot.skillPoints, level - Object.values(expected).reduce((sum, rank) => sum + rank, 0) - talents);
  }
});

test('Dire last-hits an enemy creep before denying its own creep', () => {
  const game = setup();
  game.bot.mana = 0;
  const [enemy, ally] = placeCreeps(game, [['radiant-1-0', 90, 30], ['dire-1-0', 150, 30]]);
  game.update(0.02);
  assert.equal(game.bot.attackTargetId, enemy.id);
  game.update(0.65);
  assert.equal(enemy.alive, false);
  assert.equal(game.bot.lastHits, 1);
  assert.equal(game.bot.attackTargetId, ally.id);
  game.update(1.7);
  assert.equal(ally.alive, false);
  assert.equal(game.bot.denies, 1);
});

test('Dire uses both healing items when hurt and saves the next charge while each buff is active', () => {
  const game = setup({ mode: 'sandbox' });
  const { bot } = game;
  Object.assign(bot, game.state.couriers.dire.base);
  game.issueStopCommand(bot.id);
  game.update(.01);
  assert.ok(game.buyItem(bot.id, 'salve'));
  assert.ok(game.buyItem(bot.id, 'salve'));
  Object.assign(bot, laneToWorld(300), { hp: bot.maxHp * .5 });
  game.issueStopCommand(bot.id);
  game.update(1);
  const salves = () => bot.inventory.find((item) => item?.id === 'salve')?.charges;
  const tangos = () => bot.inventory.find((item) => item?.id === 'tango').charges;
  assert.ok(bot.modifiers.salve && bot.modifiers.tango);
  assert.equal(salves(), 1);
  assert.equal(tangos(), 2);
  game.update(1);
  assert.equal(salves(), 1);
  assert.equal(tangos(), 2);
});

test('Dire escapes Radiant T1 range when focused with no allied creeps', () => {
  const { bot, state, update } = setup();
  const tower = state.entities.radiantT1;
  Object.assign(bot, laneToWorld(-350));
  tower.attackTargetId = bot.id;
  update(0.02);
  assert.ok(bot.waypoints.length > 0);
  assert.ok(distanceBetween(tower, { x: bot.targetX, y: bot.targetY }) > tower.attackRange);
  update(1.5);
  assert.ok(distanceBetween(tower, bot) > tower.attackRange);
  assert.equal(tower.attackTargetId, null);
  assert.equal(state.moveMarkers.length, 0);
});

test('Dire retreats below 26% health, heals at the fountain and then returns to lane', () => {
  const { bot, state, update } = setup();
  const fountain = state.map.bases.find(({ faction }) => faction === 'dire');
  update(0.02);
  bot.hp = bot.maxHp * 0.25;
  bot.mana = 0;
  update(0.2);
  assert.equal(bot.targetX, fountain.x);
  assert.equal(bot.targetY, fountain.y);
  for (let i = 0; i < 240 && distanceBetween(bot, fountain) > state.map.fountainRadius; i++) update(0.1);
  assert.ok(distanceBetween(bot, fountain) <= state.map.fountainRadius);
  assert.ok(bot.hp < bot.maxHp * 0.82);
  update(0.4);
  assert.ok(distanceBetween(bot, fountain) <= state.map.fountainRadius);
  // Even with enough HP, the bot waits for mana.
  bot.hp = bot.maxHp * 0.82;
  bot.mana = bot.maxMana * 0.61;
  update(0.2);
  assert.ok(bot.mana < bot.maxMana * 0.65);
  assert.ok(distanceBetween(bot, fountain) <= state.map.fountainRadius);
  bot.hp = bot.maxHp * 0.82;
  bot.mana = bot.maxMana * 0.65;
  update(0.2);
  assert.ok(bot.hp < bot.maxHp * 0.85);
  assert.equal(bot.targetX, laneToWorld(state.map.direStairs.highAlong).x);
  update(0.5);
  assert.ok(distanceBetween(bot, fountain) > state.map.fountainRadius);
  assert.ok(bot.modifiers.fountainRejuvenation);
  update(20);
  assert.ok(Math.abs(worldToLane(bot.x, bot.y).along - state.map.direStairs.highAlong) <= 20);
  assert.equal(bot.modifiers.fountainRejuvenation, undefined);
});

for (const [slot, distance] of [['Q', 105], ['W', 230], ['E', 355]]) {
  test(`Dire turns toward Radiant and finishes ${slot} through multiple decisions`, () => {
    const { bot, player, update, issueStopCommand } = setup();
    Object.assign(player, laneToWorld(210 - distance));
    issueStopCommand();
    bot.angle = bot.spawnAngle - Math.PI;
    update(0.05);
    assert.equal(bot.casting, null);
    assert.ok(bot.faceTarget);
    update(0.35);
    const cast = bot.casting;
    assert.equal(cast?.slot, slot);
    assert.ok(Math.abs(cast.angle - bot.spawnAngle) < 0.22);
    bot.hp = bot.maxHp * 0.2;
    update(0.2);
    assert.equal(bot.casting, cast);
    update(0.4);
    assert.equal(bot.casting, null);
    assert.ok(bot.abilityCooldowns[slot] > 9);
    assert.ok(player.hp < player.maxHp);
    update(0.2);
    assert.ok(bot.targetX > bot.x);
  });
}

test('Dire cancels its cast for an emergency retreat below 12% HP', () => {
  const { bot, player, update, issueStopCommand, state } = setup();
  Object.assign(player, laneToWorld(105));
  issueStopCommand();
  update(0.05);
  assert.equal(bot.casting?.slot, 'Q');
  bot.hp = bot.maxHp * 0.11;
  update(0.2);
  assert.equal(bot.casting, null);
  assert.equal(bot.abilityCooldowns.Q, 0);
  assert.equal(bot.targetX, state.map.bases[1].x);
});

test('Dire uses a Raze to finish a ranged creep when it has spare mana', () => {
  const game = setup();
  const [creep] = placeCreeps(game, [['radiant-1-3', -145, 65]]);
  game.update(0.01);
  assert.equal(game.bot.casting?.slot, 'E');
  game.update(0.6);
  assert.equal(creep.alive, false);
  assert.equal(game.bot.lastHits, 1);
});

test('Dire opens with Requiem when it has enough souls and a hurt nearby opponent', () => {
  const { bot, player, issueStopCommand, update } = setup();
  Object.assign(player, laneToWorld(90), { hp: 400 });
  issueStopCommand();
  Object.assign(bot, { level: 6, skillPoints: 6, souls: 6 });
  update(0.02);
  assert.equal(bot.casting?.slot, 'R');
  update(1.9);
  assert.ok(bot.abilityCooldowns.R > 89);
  assert.ok(player.hp < 400);
});

test('enemy hero deaths credit the killer’s team once for each side', () => {
  const { bot, player, state, issueAttackCommand, issueStopCommand, update } = setup({ botEnabled: false });
  assert.deepEqual(state.score, { radiant: 0, dire: 0 });
  Object.assign(player, laneToWorld(100), { hp: 1 });
  issueStopCommand();
  issueAttackCommand(player.id, false, bot.id);
  update(0.8);
  assert.equal(player.alive, false);
  assert.deepEqual(state.score, { radiant: 0, dire: 1 });
  update(4);
  assert.equal(player.alive, true);
  assert.deepEqual(state.score, { radiant: 0, dire: 1 });
  Object.assign(player, laneToWorld(160));
  bot.hp = 1;
  issueAttackCommand(bot.id);
  update(0.8);
  assert.equal(bot.alive, false);
  assert.deepEqual(state.score, { radiant: 1, dire: 1 });
});
