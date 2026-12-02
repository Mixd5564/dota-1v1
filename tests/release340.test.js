import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '../src/engine/engine.js';
import { getElevation, laneToWorld, resolveCliffCollision, worldToLane } from '../src/engine/map.js';
import { getArmorReduction } from '../src/engine/modifiers.js';
import { hasBackdoor, isStructureInvulnerable } from '../src/engine/structures.js';
import { getTpTargets } from '../src/engine/tp.js';
import { hasTrueSight, isPointVisible } from '../src/engine/vision.js';
import { CHANGELOG } from '../src/ui/changelogData.js';

const teams = ['radiant', 'dire'];
const objectives = ['T1', 'T2', 'T3', 'MeleeBarracks', 'RangedBarracks', 'T4Left', 'T4Right', 'Ancient', 'Fountain'];
const backdoorKinds = objectives.slice(1, -1);
const tick = 1 / 120;
const point = ({ x, y }) => ({ x, y });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

function setup(options = {}) {
  const engine = createEngine({ mode: 'sandbox', botEnabled: false, random: () => 0, ...options });
  if (options.skipPrematch && engine.state.mode === 'sandbox') engine.sandboxSkipPrematch();
  engine.state.nextWaveAt = Infinity;
  return engine;
}

function strike(engine, target, damage, attacker = engine.state.hero) {
  engine.state.projectiles.push({ ...point(target), attackerId: attacker.id, targetId: target.id, speed: 1000, damage });
  engine.update(tick);
}

test('v3.4.0 adds two ascending bases and a fountain spawn for each hero and courier', () => {
  assert.equal(CHANGELOG.find(({ version }) => version === '3.4.0')?.type, 'minor');
  const engine = setup({ skipPrematch: true });
  const { state } = engine;
  const expected = [
    [1800, 12, 90, 0, 700], [2500, 16, 172, 0, 700], [2500, 16, 172, 0, 700],
    [2200, 15, 0, 5, 0], [1300, 9, 0, 0, 0], [2600, 21, 172, 3, 700], [2600, 21, 172, 3, 700],
    [4500, 13, 0, 12, 0], [9999, 0, 250, 0, 1200],
  ];
  assert.equal(state.map.structures.length, expected.length * teams.length);
  for (const [index, team] of teams.entries()) {
    const side = index ? 1 : -1;
    const buildings = objectives.map((kind) => state.entities[team + kind]);
    assert.deepEqual(buildings.map(({ maxHp, armor, attackDamage, hpRegen, trueSight }) =>
      [maxHp, armor, attackDamage ?? 0, hpRegen ?? 0, trueSight ?? 0]), expected);
    const positions = buildings.map(({ x, y }) => worldToLane(x, y));
    assert.ok(positions.every(({ along }, i) => i === 0 || side * (along - positions[i - 1].along) >= -1e-8));
    assert.ok(positions[3].across * positions[4].across < 0);
    assert.ok(positions[5].across * positions[6].across < 0);
    assert.equal(getElevation(buildings[1].x, buildings[1].y), 1);
    assert.ok(buildings.slice(2).every(({ x, y }) => getElevation(x, y) === 2));
    const fountain = buildings.at(-1);
    assert.deepEqual(point(state.entities[team + 'Hero']), point(fountain));
    assert.deepEqual(point(state.couriers[team]), point(fountain));
    assert.equal(state.creeps.filter((creep) => creep.team === team).length, 4);
    for (const creep of state.creeps.filter((unit) => unit.team === team)) {
      assert.ok(Math.abs(worldToLane(creep.x, creep.y).along) >= 1600);
      assert.ok(side * worldToLane(creep.destination.x, creep.destination.y).along < -1900);
    }
  }
  state.entities.direT2.hp = 0;
  engine.update(tick);
  assert.equal(state.entities.direT2.alive, false);
  assert.equal(engine.sandboxJumpTo('direAncient'), true);
  assert.deepEqual(point(state.hero), point(state.entities.direAncient));
  engine.resetMatch();
  assert.ok(state.map.structures.every(({ id }) => state.entities[id].alive && state.entities[id].hp === state.entities[id].maxHp));
});

test('attack orders and incoming hits respect the chain including both T4s', () => {
  const engine = setup();
  const { state: { entities, hero } } = engine;
  const locked = () => objectives.filter((kind) => isStructureInvulnerable(engine.state, entities['dire' + kind]));
  const verify = (kind, allowed) => {
    const unit = entities['dire' + kind];
    Object.assign(hero, { x: unit.x, y: unit.y });
    engine.issueStopCommand();
    engine.issueAttackCommand(unit.id);
    assert.equal(hero.attackTargetId, allowed ? unit.id : null);
    const before = unit.hp;
    strike(engine, unit, 300);
    assert.equal(unit.hp < before, allowed);
  };
  const destroy = (kind) => {
    strike(engine, entities['dire' + kind], 100_000);
    assert.equal(entities['dire' + kind].alive, false);
  };
  assert.deepEqual(locked(), objectives.slice(1));
  verify('T1', true);
  verify('T2', false);
  destroy('T1');
  verify('T2', true);
  verify('T3', false);
  destroy('T2');
  verify('T3', true);
  for (const kind of objectives.slice(3, 7)) verify(kind, false);
  destroy('T3');
  for (const kind of objectives.slice(3, 7)) verify(kind, true);
  destroy('T4Right');
  verify('Ancient', false);
  destroy('T4Left');
  verify('Ancient', true);
  verify('Fountain', false);
});

test('backdoor halves damage and restores 90 HP/s to its checkpoint, with independent 15-second timers', () => {
  const engine = setup({ skipPrematch: true });
  const { state } = engine;
  const { entities } = state;
  const creep = state.creeps.find((unit) => unit.team === 'radiant');
  for (const unit of state.creeps) unit.moveSpeed = 0;
  for (const kind of backdoorKinds) {
    const unit = entities['dire' + kind];
    Object.assign(unit, { armor: 0, requires: [], hpRegen: 0, hp: unit.maxHp - 100 });
    const startingHp = unit.hp;
    assert.equal(hasBackdoor(state, unit), true);
    strike(engine, unit, 300);
    near(unit.hp, startingHp - 150);
    engine.update(.5);
    near(unit.hp, startingHp - 105);
    strike(engine, unit, 200);
    engine.update(3);
    near(unit.hp, startingHp);
  }
  assert.equal(hasBackdoor(state, entities.direT1), false);
  assert.equal(hasBackdoor(state, entities.direFountain), false);
  const outer = worldToLane(entities.direT2.x, entities.direT2.y).along;
  Object.assign(creep, laneToWorld(outer - 890), { hp: 100000, maxHp: 100000 });
  engine.update(tick);
  assert.equal(hasBackdoor(state, entities.direT2), false);
  assert.equal(hasBackdoor(state, entities.direT3), true);
  Object.assign(creep, laneToWorld(state.map.baseApproach + 5));
  engine.update(tick);
  for (const kind of backdoorKinds) assert.equal(hasBackdoor(state, entities['dire' + kind]), false);
  const unit = entities.direT2;
  const before = unit.hp;
  strike(engine, unit, 100);
  near(unit.hp, before - 100);
  creep.hp = 0;
  engine.update(tick);
  engine.update(14.98);
  assert.equal(hasBackdoor(state, unit), false);
  assert.equal(hasBackdoor(state, entities.direAncient), false);
  engine.update(.025);
  assert.equal(hasBackdoor(state, unit), true);
  assert.equal(hasBackdoor(state, entities.direAncient), true);
  near(unit.hp, before - 100);
});

test('fountain restores allies and Bottle, detects through trees, and fires stacking True Strike at intruders', () => {
  const engine = setup();
  const { state } = engine;
  const { hero, entities } = state;
  for (const { id } of state.map.towers) entities[id].attackRange = 0;
  const fountain = entities.radiantFountain;
  hero.gold = 1200;
  assert.equal(engine.buyItem(hero.id, 'bottle'), true);
  hero.inventory[0].charges = 0;
  hero.hp = 100;
  hero.mana = 10;
  engine.update(.1);
  assert.ok(hero.hp > 100 && hero.mana > 10);
  assert.equal(hero.inventory[0].charges, 3);
  assert.ok(fountain.attackRange < fountain.trueSight);
  assert.equal(fountain.attackCooldown, .15);
  const base = worldToLane(fountain.x, fountain.y).along;
  const edge = laneToWorld(base + fountain.attackRange);
  const outside = laneToWorld(base + fountain.attackRange + 1);
  state.trees.push({ ...laneToWorld(base + 120), alive: true, radius: 25 });
  assert.ok(hasTrueSight(state, 'radiant', edge.x, edge.y));
  assert.ok(isPointVisible(state, 'radiant', edge.x, edge.y));
  const beyondDetection = laneToWorld(base, fountain.trueSight + 1);
  assert.equal(hasTrueSight(state, 'radiant', beyondDetection.x, beyondDetection.y), false);

  const rival = entities.direHero;
  Object.assign(rival, outside, { armor: 0, hpRegen: 0, hp: 800, maxHp: 800 });
  delete rival.modifiers.fountainRejuvenation;
  engine.issueStopCommand(rival.id);
  engine.update(tick);
  assert.ok(!state.projectiles.some(({ kind }) => kind === 'fountain'));
  Object.assign(rival, edge);
  engine.issueStopCommand(rival.id);
  engine.update(tick);
  const first = state.projectiles.find(({ kind }) => kind === 'fountain');
  assert.equal(first.targetId, rival.id);
  assert.equal(first.isMiss, false);
  for (let i = 0; i < 100 && !rival.modifiers.fountainSwipes; i++) engine.update(tick);
  assert.equal(rival.modifiers.fountainSwipes.stacks, 1);
  near(rival.hp, 550);
  for (let i = 0; i < 40 && rival.modifiers.fountainSwipes.stacks < 2; i++) engine.update(tick);
  assert.equal(rival.modifiers.fountainSwipes.stacks, 2);
  near(rival.hp, 297);
  assert.equal(rival.modifiers.fountainSwipes.duration, 5);
  engine.update(.45);
  assert.equal(rival.alive, false);

  const courier = state.couriers.dire;
  Object.assign(courier, laneToWorld(base + 70));
  engine.update(.5);
  assert.equal(courier.alive, false);
  state.nextWaveAt = 0;
  engine.sandboxSkipPrematch();
  const creep = state.creeps.find((unit) => unit.team === 'dire');
  Object.assign(creep, laneToWorld(base + 70), { moveSpeed: 0 });
  engine.update(.8);
  assert.equal(creep.alive, false);
});

test('base stairs are walkable, require high-ground vision and apply the 25% uphill miss', () => {
  let roll = .249;
  const engine = setup({ random: () => roll });
  const { state } = engine;
  const { hero, entities } = state;
  const enemy = entities.direHero;
  for (const unit of state.units) if (unit !== hero && unit !== enemy) unit.alive = false;
  const { riverAlong, highAlong } = state.map.baseRamps[1];
  const start = laneToWorld(riverAlong - 30);
  const end = laneToWorld(highAlong + 5);
  assert.deepEqual(resolveCliffCollision(start.x, start.y, end.x, end.y, hero.radius), end);
  const cliffFoot = laneToWorld(riverAlong - 30, 200), cliffTop = laneToWorld(highAlong + 5, 200);
  const blocked = resolveCliffCollision(cliffFoot.x, cliffFoot.y, cliffTop.x, cliffTop.y, hero.radius);
  assert.equal(getElevation(blocked.x, blocked.y), 1);
  Object.assign(hero, start, { angle: -Math.PI / 4 });
  Object.assign(enemy, end);
  engine.issueStopCommand(enemy.id);
  assert.equal(isPointVisible(state, hero.team, enemy.x, enemy.y), false);
  engine.issueAttackCommand(enemy.id);
  assert.equal(hero.attackTargetId, null);
  state.wards.push({ ...point(enemy), type: 'ward', team: hero.team, expiresAt: 60 });
  assert.equal(isPointVisible(state, hero.team, enemy.x, enemy.y), true);
  engine.issueAttackCommand(enemy.id);
  const shot = () => state.projectiles.find(({ targetId }) => targetId === enemy.id);
  for (let i = 0; i < 100 && !shot(); i++) engine.update(tick);
  assert.equal(shot()?.isMiss, true);
  roll = .25;
  engine.update(1.7);
  assert.ok(enemy.hp < enemy.maxHp);
});

test('Presence and Glyph cover every structure, and living allied buildings accept TP', () => {
  const engine = setup();
  const { state } = engine;
  const { entities, hero } = state;
  hero.level = 15;
  hero.skillPoints = 2;
  assert.ok(engine.levelUpAbility(hero.id, 'presence'));
  hero.talents.presenceBuildings = true;
  assert.deepEqual(new Set(getTpTargets(state, hero).map(({ id }) => id)), new Set(objectives.map((kind) => 'radiant' + kind)));
  assert.ok(engine.triggerGlyph('radiant'));
  engine.update(tick);
  for (const kind of objectives) {
    const friendly = entities['radiant' + kind];
    const enemy = entities['dire' + kind];
    Object.assign(hero, point(enemy));
    assert.equal(getArmorReduction(state, enemy), 4, kind);
    assert.equal(friendly.fortified, true, kind);
    strike(engine, friendly, 500, entities.direHero);
    assert.equal(friendly.hp, friendly.maxHp, kind);
    engine.sandboxRefresh();
    hero.tpSlot.charges = 1;
    assert.ok(engine.issueTpCommand(friendly.x, friendly.y), kind);
    const { destination } = hero.tpChannel;
    const landingRadius = kind === 'T1' ? 140 : kind === 'Fountain' ? 0 : 76;
    near(Math.hypot(destination.x - friendly.x, destination.y - friendly.y), landingRadius);
    engine.issueStopCommand();
  }
  entities.radiantMeleeBarracks.alive = false;
  assert.ok(!getTpTargets(state, hero).includes(entities.radiantMeleeBarracks));
});

test('the Ancient-mode bot follows its wave to T2 and leaves the hostile fountain radius', () => {
  const engine = setup({ mode: 'duel', winCondition: 'ancient', botEnabled: true, skipPrematch: true });
  const { state: { entities, creeps } } = engine;
  const bot = entities.direHero;
  const ally = creeps.find((creep) => creep.team === bot.team);
  entities.radiantT1.alive = false;
  const towerAlong = worldToLane(entities.radiantT2.x, entities.radiantT2.y).along;
  Object.assign(bot, laneToWorld(towerAlong + 310));
  engine.issueStopCommand(bot.id);
  Object.assign(ally, laneToWorld(towerAlong + 20), { moveSpeed: 0, attackTargetId: 'radiantT2' });
  engine.update(.2);
  assert.equal(bot.attackTargetId, 'radiantT2');

  const fountain = entities.radiantFountain;
  const safeAlong = worldToLane(fountain.x, fountain.y).along + fountain.attackRange;
  Object.assign(bot, laneToWorld(safeAlong - 180));
  engine.issueStopCommand(bot.id);
  engine.update(.2);
  assert.ok(worldToLane(bot.targetX, bot.targetY).along > safeAlong);
  assert.equal(bot.attackTargetId, null);
});

for (const [winCondition, kills, objective] of [
  ['classic', 2, 'T1'], ['ancient', Infinity, 'Ancient'], ['tower', Infinity, 'T1'], ['blitz', 1, 'T1'],
]) {
  test(`${winCondition} ends only at its kill threshold or its selected building`, () => {
    const engine = setup({ mode: 'duel', winCondition });
    const { state } = engine;
    state.score.dire = Number.isFinite(kills) ? kills - 1 : 50;
    engine.update(tick);
    assert.equal(state.matchResult, null);
    if (Number.isFinite(kills)) {
      state.score.dire++;
      engine.update(tick);
      assert.equal(state.matchResult.winner, 'dire');
      assert.equal(state.matchResult.reason, 'kills');
    }
    engine.resetMatch();
    assert.equal(state.winCondition, winCondition);
    state.nextWaveAt = Infinity;
    const other = objective === 'T1' ? 'Ancient' : 'T1';
    state.entities['dire' + other].hp = 0;
    engine.update(tick);
    assert.equal(state.matchResult, null);
    state.entities['dire' + objective].hp = 0;
    engine.update(tick);
    assert.equal(state.matchResult.winner, 'radiant');
    assert.equal(state.matchResult.reason, objective === 'T1' ? 'tower' : 'ancient');
    if (objective === 'Ancient') assert.ok(state.itemEffects.some(({ id }) => id === 'ancient_collapse'));
  });
}
