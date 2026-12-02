import assert from 'node:assert/strict';
import test from 'node:test';
import { separateCreeps } from '../src/engine/creeps.js';
import { createEngine } from '../src/engine/engine.js';
import {
  buildPath, direStairs, getElevation, getZone, isInStairsCorridor, laneToWorld,
  radiantStairs, resolveCliffCollision,
} from '../src/engine/map.js';

const radius = 22;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function collide(start, end, unitRadius = radius) {
  return resolveCliffCollision(start.x, start.y, end.x, end.y, unitRadius);
}

function setup(start) {
  const engine = createEngine({ random: () => 0.9, botEnabled: false });
  engine.state.nextWaveAt = Infinity;
  Object.assign(engine.state.hero, start);
  engine.issueStopCommand();
  return engine;
}

test('both cliffs block a long crossing and preserve movement along the bank', () => {
  for (const [side, stairs, zone] of [[-1, radiantStairs, 'radiant_hg'], [1, direStairs, 'dire_hg']]) {
    const river = laneToWorld(0, 290);
    const highGround = laneToWorld(side * 340, 420);
    const blocked = collide(river, highGround);
    assert.equal(getZone(blocked.x, blocked.y), 'river');
    assert.ok(distance(blocked, laneToWorld(stairs.riverAlong - side * radius, 420)) < 1e-7);
    const reverse = collide(highGround, river);
    assert.equal(getZone(reverse.x, reverse.y), zone);
    assert.ok(distance(reverse, laneToWorld(stairs.riverAlong + side * radius, 290)) < 1e-7);
  }
});

test('stairs connect elevations at the center and block a unit at either railing', () => {
  const start = laneToWorld(0);
  assert.equal(getElevation(start.x, start.y), 0);
  for (const stairs of [radiantStairs, direStairs]) {
    const top = laneToWorld(stairs.highAlong);
    assert.deepEqual(collide(start, top), top);
    assert.equal(getElevation(top.x, top.y), 1);
    const middle = (stairs.highAlong + stairs.riverAlong) / 2;
    const center = laneToWorld(middle);
    assert.ok(isInStairsCorridor(center.x, center.y));
    for (const side of [-1, 1]) {
      const outside = laneToWorld(middle, side * (stairs.halfWidth + 70));
      assert.equal(isInStairsCorridor(outside.x, outside.y), false);
      const stopped = collide(center, outside);
      assert.ok(distance(stopped, laneToWorld(middle, side * (stairs.halfWidth - radius))) < 1e-7);
    }
    const nearRail = stairs.halfWidth - radius / 2;
    const blocked = collide(laneToWorld(0, nearRail), laneToWorld(stairs.highAlong, nearRail));
    assert.equal(getElevation(blocked.x, blocked.y), 0);
  }
});

test('direct routes stay direct, while a side click crosses the bank through stairs', () => {
  const directStart = laneToWorld(-300);
  const directEnd = laneToWorld(300);
  assert.deepEqual(buildPath(directStart.x, directStart.y, directEnd.x, directEnd.y), [directEnd]);

  for (const start of [laneToWorld(0, 400), laneToWorld(-155, 400)]) {
    const end = laneToWorld(155, 400);
    const route = buildPath(start.x, start.y, end.x, end.y, radius);
    assert.ok(route.length >= 3);
    assert.deepEqual(route.at(-1), end);
    const engine = setup(start);
    engine.issueMoveCommand(end.x, end.y);
    assert.deepEqual(engine.state.hero.waypoints, route);
    engine.update(9);
    assert.ok(distance(engine.state.hero, end) < 1e-7);
    assert.deepEqual(engine.state.hero.waypoints, []);
  }
});

test('attack-move and pursuit go around cliffs while keeping their respective orders', () => {
  const start = laneToWorld(0, 460);
  const end = laneToWorld(-155, 460);
  const attackMove = setup(start);
  attackMove.issueAttackMoveCommand(end.x, end.y);
  assert.ok(attackMove.state.hero.waypoints.length > 1);
  attackMove.update(8);
  assert.ok(distance(attackMove.state.hero, end) < 1e-7);
  assert.equal(attackMove.state.attackMove, false);

  const pursuit = setup(start);
  const { direHero, direT1 } = pursuit.state.entities;
  Object.assign(direHero, laneToWorld(450, 460));
  pursuit.state.wards.push({ x: direHero.x, y: direHero.y, team: 'radiant', expiresAt: 180 });
  direT1.attackDamage = 0;
  pursuit.issueAttackCommand(direHero.id);
  pursuit.update(0.1);
  assert.ok(pursuit.state.hero.waypoints.length > 1);
  pursuit.update(8);
  assert.ok(direHero.hp < direHero.maxHp);
  assert.equal(pursuit.state.hero.attackTargetId, direHero.id);
});

test('creep separation cannot push a creep across the river edge', () => {
  const a = { radius: 15, alive: true, ...laneToWorld(116, 300) };
  const b = { radius: 15, alive: true, ...laneToWorld(105, 300) };
  const originalB = { ...b };
  separateCreeps([a, b], 0.1);
  assert.equal(getZone(a.x, a.y), 'river');
  assert.ok(distance(a, laneToWorld(direStairs.riverAlong - a.radius, 300)) < 1e-7);
  assert.ok(distance(b, originalB) > 1);
});

test('a blocked click near the map boundary snaps to a reachable point', () => {
  const engine = setup({ x: 420, y: 420 });
  const end = { x: radius, y: 223 };
  engine.state.trees = [];
  engine.issueMoveCommand(end.x, end.y);
  const destination = engine.state.hero.waypoints.at(-1);
  assert.ok(destination.x >= radius - 1e-7);
  engine.update(45);
  assert.ok(distance(engine.state.hero, destination) < 1e-7);
});
