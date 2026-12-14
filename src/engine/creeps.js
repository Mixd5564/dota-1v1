import { ITEM_RANGE_SCALE, LANE_CREEP_MOVE_SPEED } from './config.js';
import { createUnit } from './entities.js';
import { laneToWorld, worldToLane } from './map.js';
import { distanceBetween, moveUnit, resolveAlliedHeroCollision } from './movement.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { inRange, isEnemy, setAttackTarget } from './targeting.js';
import { hasLineOfSight, isEntityVisible, isInvisible } from './vision.js';
import { isStructure, isStructureInvulnerable } from './structures.js';

const WAVE_INTERVAL = 30;
export const CREEP_AGGRO_RANGE = Math.round(500 * ITEM_RANGE_SCALE);
const CHASE_RANGE = 440;
const PULL_RANGE = CREEP_AGGRO_RANGE / 2;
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
        laneState: 'march', laneOffset: across, aggroTargetId: null, aggroUntil: 0,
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
    if (!isEnemy(hero, creep) || distanceBetween(hero, creep) > CREEP_AGGRO_RANGE + 1e-8
      || !canSee(state, creep, hero)) continue;
    creep.aggroTargetId = hero.id;
    creep.aggroUntil = state.matchTime + AGGRO_DURATION;
    creep.laneState = 'heroAggro';
    creep.chaseOrigin ??= { x: creep.x, y: creep.y };
    setAttackTarget(creep, hero.id);
    hero.creepAggroReadyAt = state.matchTime + AGGRO_COOLDOWN;
  }
}

function canSee(state, creep, unit) {
  return (!isInvisible(unit) && hasLineOfSight(creep, unit, state)) || isEntityVisible(state, creep.team, unit);
}

function nearbyCreepTarget(state, creep, excludedId) {
  let best, bestPriority = Infinity, bestDistance = Infinity;
  for (const unit of state.units) {
    if (!isEnemy(creep, unit) || unit.id === excludedId || unit.modifiers?.cyclone) continue;
    const distance = (creep.x - unit.x) ** 2 + (creep.y - unit.y) ** 2;
    if (distance > CREEP_AGGRO_RANGE ** 2 + 1e-6) continue;
    const victim = state.entities[unit.attackTargetId];
    let priority;
    // Let a wave join a pull without diverting it into a camp being farmed inside its box.
    const pulled = unit.type === 'neutral' && unit.campState === 'aggro'
      && (victim?.type === 'creep' || (unit.outsideSince != null && distance <= PULL_RANGE ** 2));
    if (unit.type === 'hero' || unit.type === 'creep' || pulled) {
      priority = 3;
      if (victim?.alive && victim.team === creep.team && inRange(unit, victim)) {
        if (victim.type === 'hero') priority = unit.type === 'hero' ? 0 : 1;
        if (victim.type === 'creep') priority = 2;
      }
    } else if (isStructure(unit) && unit.type !== 'fountain' && !isStructureInvulnerable(state, unit)) {
      priority = unit.type === 'tower' ? 4 : unit.structure === 'Ancient' ? 6 : 5;
    } else continue;
    if (priority > bestPriority || (priority === bestPriority && distance >= bestDistance)
      || !canSee(state, creep, unit)) continue;
    best = unit;
    bestPriority = priority;
    bestDistance = distance;
  }
  return best;
}

export function chooseCreepTarget(state, creep) {
  const forced = state.entities[creep.aggroTargetId];
  if (state.matchTime < creep.aggroUntil - 1e-8 && isEnemy(creep, forced) && !forced.modifiers?.cyclone
    && withinLeash(creep, forced) && canSee(state, creep, forced)) return forced;
  creep.aggroTargetId = null;
  const excluded = state.matchTime < creep.deaggroUntil ? creep.deaggroId : null;
  const candidate = nearbyCreepTarget(state, creep, excluded);
  const victim = state.entities[candidate?.attackTargetId];
  const defendingHero = victim?.alive && victim.type === 'hero' && victim.team === creep.team
    && inRange(candidate, victim);
  const current = state.entities[creep.attackTargetId];
  // Keep the wave in combat with its engaged target until it loses contact or a hero needs defense.
  const engaged = current?.type === 'creep' || (current?.type === 'neutral' && current.campState === 'aggro');
  if (!defendingHero && engaged && current.id !== excluded && isEnemy(creep, current)
    && !current.modifiers?.cyclone && withinLeash(creep, current) && canSee(state, creep, current)) {
    return current;
  }
  return candidate && withinLeash(creep, candidate) ? candidate : undefined;
}

function withinLeash(creep, target) {
  return distanceBetween(creep, target) <= CHASE_RANGE
    && (!creep.chaseOrigin || distanceBetween(creep.chaseOrigin, target) <= CHASE_RANGE);
}

export function updateLaneCreepOrder(state, creep) {
  const target = chooseCreepTarget(state, creep);
  if (target) {
    creep.chaseOrigin ??= { x: creep.x, y: creep.y };
    creep.laneState = target.id === creep.aggroTargetId ? 'heroAggro' : 'combat';
    creep.laneReturn = null;
  } else if (creep.laneState === 'combat' || creep.laneState === 'heroAggro') {
    const { along } = worldToLane(creep.x, creep.y);
    creep.laneReturn = laneToWorld(along, creep.laneOffset ?? worldToLane(creep.destination.x, creep.destination.y).across);
    creep.chaseOrigin = null;
    creep.laneState = 'returnToLane';
  }
  if (creep.laneReturn && distanceBetween(creep, creep.laneReturn) <= 8) {
    creep.laneReturn = null;
    creep.laneState = 'march';
  }
  setAttackTarget(creep, target?.id);
  return target;
}

export function dropCreepAggro(state, hero) {
  let dropped = false;
  for (const creep of state.creeps) {
    if (!isEnemy(creep, hero) || !creep.alive
      || (creep.aggroTargetId !== hero.id && creep.attackTargetId !== hero.id)) continue;
    const alternative = nearbyCreepTarget(state, creep, hero.id);
    if (!alternative) continue;
    creep.deaggroId = hero.id;
    creep.deaggroUntil = Math.max(state.matchTime + 1, creep.aggroUntil ?? 0);
    creep.aggroTargetId = null;
    setAttackTarget(creep, alternative.id);
    dropped = true;
  }
  return dropped;
}

export function separateCreeps(creeps, dt, entities, trees) {
  for (let i = 0; i < creeps.length; i++) {
    const a = creeps[i];
    if (!a.alive || a.modifiers?.hookPull || a.modifiers?.dismembered) continue;
    for (let j = i + 1; j < creeps.length; j++) {
      const b = creeps[j];
      if (!b.alive || b.modifiers?.hookPull || b.modifiers?.dismembered) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minimum = a.radius + b.radius;
      if (Math.abs(dx) >= minimum || Math.abs(dy) >= minimum) continue;
      const distance = Math.hypot(dx, dy);
      const push = Math.max(0, minimum - distance) * Math.min(0.5, 14 * dt);
      let x = distance ? dx / distance * push : push;
      let y = distance ? dy / distance * push : 0;
      const target = a.kind === 'melee' && b.kind === 'melee' && a.team === b.team
        && a.attackTargetId === b.attackTargetId && entities?.[a.attackTargetId];
      if (target) {
        const tx = target.x - (a.x + b.x) / 2, ty = target.y - (a.y + b.y) / 2;
        const length = Math.hypot(tx, ty);
        if (length > 1e-6) {
          const sign = dx * -ty + dy * tx < 0 ? -1 : 1;
          x = x * .5 - ty / length * push * sign;
          y = y * .5 + tx / length * push * sign;
        }
      }
      moveUnit(a, a.x - x, a.y - y, false, trees);
      moveUnit(b, b.x + x, b.y + y, false, trees);
    }
  }
  for (const creep of creeps) {
    const hero = entities?.[`${creep.team}Hero`];
    if (creep.alive && hero?.alive && !creep.modifiers?.hookPull && !creep.modifiers?.dismembered)
      resolveAlliedHeroCollision(creep, hero, creep.x, creep.y, trees);
  }
}

// Pathing and all collision corrections share one displacement limit per simulation step.
export function limitCreepDisplacement(creep, startX, startY, dt, trees) {
  const dx = creep.x - startX;
  const dy = creep.y - startY;
  const distance = Math.hypot(dx, dy);
  const limit = toWorldSpeed(getMoveSpeed(creep)) * dt;
  if (distance <= limit + 1e-8) return;

  const ratio = limit / distance;
  creep.x = startX;
  creep.y = startY;
  // Resolve cliffs again because the shorter segment may take a different route.
  moveUnit(creep, startX + dx * ratio, startY + dy * ratio, false, trees);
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
