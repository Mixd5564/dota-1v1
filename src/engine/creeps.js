import { LANE_CREEP_MOVE_SPEED } from './config.js';
import { createUnit } from './entities.js';
import { getElevation, laneToWorld } from './map.js';
import { distanceBetween, moveUnit, resolveAlliedHeroCollision } from './movement.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { isEnemy, nearestEnemyIn, setAttackTarget } from './targeting.js';
import { isEntityVisible, isInvisible } from './vision.js';
import { isStructureInvulnerable } from './structures.js';
import { hasLineOfSight } from './vision.js';

const WAVE_INTERVAL = 30;
const DETECTION_RANGE = 300;
const AGGRO_DURATION = 2.3;
const AGGRO_COOLDOWN = 3;
const CREEP_STATS = {
  melee: {
    maxHp: 550, armor: 2, attackDamage: 21, attackRange: 42, attackPoint: 0.35,
    attackCooldown: 1, projectileSpeed: 0, radius: 15, goldBounty: 38, xpBounty: 57,
  },
  ranged: {
    maxHp: 300, armor: 0, attackDamage: 24, attackRange: 250, attackPoint: 0.4,
    attackCooldown: 1, projectileSpeed: 720, radius: 14, goldBounty: 48, xpBounty: 69,
  },
};
const FORMATION = [
  ['melee', 0, -38], ['melee', 0, 0], ['melee', 0, 38], ['ranged', 54, 0],
];

function spawnWave(state) {
  const wave = ++state.waveCount;
  for (const [team, direction] of [['radiant', 1], ['dire', -1]]) {
    for (const [index, [kind, behind, offset]] of FORMATION.entries()) {
      const across = direction * offset;
      const position = laneToWorld(-direction * (state.map.creepSpawnDistance + behind), across);
      const destination = laneToWorld(direction * state.map.creepDestinationDistance, across);
      const id = `${team}-${wave}-${index}`;
      const creep = {
        ...createUnit(id, 'creep', team, position, CREEP_STATS[kind]),
        kind, destination, moveSpeed: LANE_CREEP_MOVE_SPEED, turnRate: 12,
        waypoints: [], pathDestination: null,
        angle: direction === 1 ? -Math.PI / 4 : 3 * Math.PI / 4,
        aggroTargetId: null, aggroUntil: 0,
      };
      state.creeps.push(creep);
      state.units.push(creep);
      state.entities[id] = creep;
    }
  }
}

export function updateWaves(state, dt) {
  state.matchTime += dt;
  if (Math.abs(state.matchTime) < 1e-8) state.matchTime = 0;
  if (state.matchTime < 0) return;
  while (state.matchTime + 1e-8 >= state.nextWaveAt) {
    spawnWave(state);
    state.nextWaveAt += WAVE_INTERVAL;
  }
}

export function drawCreepAggro(state, hero) {
  if (state.matchTime < hero.creepAggroReadyAt - 1e-8) return;
  for (const creep of state.creeps) {
    if (!isEnemy(hero, creep) || distanceBetween(hero, creep) > DETECTION_RANGE) continue;
    creep.aggroTargetId = hero.id;
    creep.aggroUntil = state.matchTime + AGGRO_DURATION;
    setAttackTarget(creep, hero.id);
    hero.creepAggroReadyAt = state.matchTime + AGGRO_COOLDOWN;
  }
}

export function chooseCreepTarget(state, creep) {
  const forced = state.entities[creep.aggroTargetId];
  const detectable = (unit) => !isInvisible(unit) || isEntityVisible(state, creep.team, unit);
  if (state.matchTime < creep.aggroUntil - 1e-8 && isEnemy(creep, forced) && detectable(forced)) return forced;
  creep.aggroTargetId = null;
  return nearestEnemyIn(state.units, creep, DETECTION_RANGE, (unit) => unit.type !== 'courier' && unit.type !== 'neutral'
    && !isStructureInvulnerable(state, unit) && detectable(unit)
    && (getElevation(unit.x, unit.y) !== 2 || hasLineOfSight(creep, unit, state)));
}

export function separateCreeps(creeps, dt, entities) {
  for (let i = 0; i < creeps.length; i++) {
    const a = creeps[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < creeps.length; j++) {
      const b = creeps[j];
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minimum = a.radius + b.radius;
      if (Math.abs(dx) >= minimum || Math.abs(dy) >= minimum) continue;
      const distance = Math.hypot(dx, dy);
      const push = Math.max(0, minimum - distance) * Math.min(0.5, 10 * dt);
      const x = distance ? dx / distance * push : push;
      const y = distance ? dy / distance * push : 0;
      moveUnit(a, a.x - x, a.y - y);
      moveUnit(b, b.x + x, b.y + y);
    }
  }
  for (const creep of creeps) {
    const hero = entities?.[`${creep.team}Hero`];
    if (creep.alive && hero?.alive) resolveAlliedHeroCollision(creep, hero, creep.x, creep.y);
  }
}

// Pathing and all collision corrections share one displacement limit per simulation step.
export function limitCreepDisplacement(creep, startX, startY, dt) {
  const dx = creep.x - startX;
  const dy = creep.y - startY;
  const distance = Math.hypot(dx, dy);
  const limit = toWorldSpeed(getMoveSpeed(creep)) * dt;
  if (distance <= limit + 1e-8) return;

  const ratio = limit / distance;
  creep.x = startX;
  creep.y = startY;
  // Resolve cliffs again because the shorter segment may take a different route.
  moveUnit(creep, startX + dx * ratio, startY + dy * ratio);
  creep.pathDestination = null;
}

export function removeDeadCreeps(state) {
  for (let i = state.creeps.length - 1; i >= 0; i--) {
    const creep = state.creeps[i];
    if (creep.alive) continue;
    state.creeps.splice(i, 1);
    state.units.splice(state.units.indexOf(creep), 1);
    delete state.entities[creep.id];
  }
}
