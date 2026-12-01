import assert from 'node:assert/strict';
import test from 'node:test';
import { HERO, LANE_CREEP_MOVE_SPEED, MS_TO_PX } from '../src/engine/config.js';
import { createLaneMatch } from './laneMatch.js';
import { laneToWorld, worldToLane } from '../src/engine/map.js';
import { clearPath, distanceBetween } from '../src/engine/movement.js';

function scenario(start, destination, blocker) {
  const engine = createLaneMatch({ botEnabled: false, mode: 'sandbox' });
  engine.update(1);
  const { state } = engine;
  const creep = state.creeps[1];
  state.creeps = [creep];
  state.units = state.units.filter((unit) => unit.type !== 'creep' || unit === creep);
  state.nextWaveAt = Infinity;
  Object.assign(creep, start, { destination });
  clearPath(creep);
  const place = blocker ?? laneToWorld(-800, -300);
  Object.assign(state.hero, place, { targetX: place.x, targetY: place.y });
  Object.assign(state.entities.direHero, laneToWorld(900));
  return { engine, creep, hero: state.hero };
}

test('an allied hero holds position, forces a tangent and reduces wave progress', () => {
  const start = laneToWorld(-880);
  const end = laneToWorld(-300);
  const block = laneToWorld(-810);
  const active = scenario(start, end, block);
  const free = scenario(start, end);
  let tookDetour = false;
  for (let frame = 0; frame < 144; frame++) {
    active.engine.update(1 / 120);
    free.engine.update(1 / 120);
    const { creep, hero } = active;
    assert.ok(distanceBetween(creep, hero) >= creep.radius + hero.radius - 1e-6);
    tookDetour ||= Math.abs(worldToLane(creep.x, creep.y).across) > 20;
  }
  assert.equal(active.hero.x, block.x);
  assert.equal(active.hero.y, block.y);
  assert.ok(tookDetour);
  const progress = ({ creep }) => worldToLane(creep.x, creep.y).along;
  assert.ok(progress(active) > -810, 'the creep passes the hero');
  assert.ok(progress(active) < progress(free) - 28, 'the hero noticeably slows the creep');
});

test('creeps bypass a hero at the edge of the radiant stair corridor without crossing a cliff', () => {
  const end = laneToWorld(-30, 74);
  const { engine, creep, hero } = scenario(laneToWorld(-265, 74), end, laneToWorld(-169, 73));
  for (let frame = 0; frame < 300; frame++) {
    engine.update(1 / 120);
    assert.ok(distanceBetween(creep, hero) >= creep.radius + hero.radius - 1e-6);
    const { along, across } = worldToLane(creep.x, creep.y);
    if (along > -200 && along < -132) assert.ok(Math.abs(across) < 82);
  }
  assert.ok(distanceBetween(creep, end) < 1e-6);
});

test('march, aggro, hero collisions and separation share a creep speed limit', () => {
  const start = laneToWorld(-880);
  const end = laneToWorld(-300);
  const dt = 1 / 120;
  const baseSpeed = LANE_CREEP_MOVE_SPEED * MS_TO_PX;
  assert.equal(LANE_CREEP_MOVE_SPEED, 325);
  assert.equal(HERO.moveSpeed, 305);
  assert.ok(Math.abs(baseSpeed - 178.75) < 1e-10);

  const march = scenario(start, end);
  const chase = scenario(start, end);
  const enemy = chase.engine.state.entities.direHero;
  Object.assign(enemy, laneToWorld(-780, 20));
  Object.assign(chase.creep, { aggroTargetId: enemy.id, aggroUntil: 10 });

  const blocked = scenario(start, end, laneToWorld(-810));
  const stairs = scenario(laneToWorld(-265, 74), laneToWorld(-30, 74), laneToWorld(-169, 73));
  const crowded = scenario(start, end);
  const { state } = crowded.engine;
  const neighbor = {
    ...crowded.creep, ...laneToWorld(-891), id: 'neighbor', waypoints: [], modifiers: {},
  };
  state.creeps.push(neighbor);
  state.units.push(neighbor);
  state.entities[neighbor.id] = neighbor;

  const slowed = scenario(start, end);
  slowed.creep.modifiers.requiemSlow = { slow: 0.25, remaining: 5 };
  for (const [name, { engine, creep }] of Object.entries({ march, chase, blocked, stairs, crowded, slowed })) {
    const movers = engine.state.creeps;
    const limit = name === 'slowed' ? baseSpeed * 0.75 : baseSpeed;
    let traveled = 0;
    for (let frame = 0; frame < 120; frame++) {
      const previous = movers.map(({ x, y }) => ({ x, y }));
      engine.update(dt);
      movers.forEach((unit, i) => {
        const step = distanceBetween(previous[i], unit);
        assert.ok(step <= limit * dt + 1e-7, name + ' exceeded the per-tick limit');
        if (unit === creep) traveled += step;
      });
    }
    assert.ok(traveled > 0 && traveled <= limit + 1e-5, name + ' exceeded the per-second limit');
    if (name === 'march') assert.ok(Math.abs(traveled - limit) < 1e-5);
  }
});
