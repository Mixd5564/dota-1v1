import { isEntityVisible, isInvisible } from './vision.js';
import { distanceBetween } from './movement.js';
import { inRange, isEnemy, nearestEnemyIn, setAttackTarget } from './targeting.js';

function defendsHero(tower, victim) {
  return victim?.alive && victim.type === 'hero' && victim.team === tower.team && inRange(tower, victim);
}

export function chooseTowerTarget(state, tower) {
  const current = state.entities[tower.attackTargetId];
  const fountain = tower.type === 'fountain';
  const combatant = ({ type }) => type === 'hero' || type === 'creep' || type === 'courier';
  const detectable = (unit) => !isInvisible(unit) || isEntityVisible(state, tower.team, unit);
  if (isEnemy(tower, current) && (!fountain || combatant(current)) && inRange(tower, current) && detectable(current)) return current;

  const range = tower.attackRange + 1e-8;
  let best, bestPriority = Infinity, bestDistance = range;
  for (const unit of state.units) {
    if (Math.abs(unit.x - tower.x) > range || Math.abs(unit.y - tower.y) > range
      || !isEnemy(tower, unit) || fountain && !combatant(unit)) continue;
    const distance = distanceBetween(tower, unit);
    if (distance > range) continue;
    let priority = 0;
    if (!fountain) {
      if (unit.type === 'hero' && defendsHero(tower, state.entities[unit.attackTargetId])) priority = 0;
      else if (unit.attackTargetId === tower.id) priority = 1;
      else if (unit.type === 'creep') priority = 2;
      else if (unit.type === 'hero') priority = 3;
      else if (unit.type === 'courier') priority = 4;
      else continue;
    }
    if (priority > bestPriority || priority === bestPriority && distance > bestDistance || !detectable(unit)) continue;
    best = unit;
    bestPriority = priority;
    bestDistance = distance;
  }
  return best;
}

export function defendAgainstHeroHit(state, attacker, victim) {
  if (victim.type !== 'hero' || attacker?.type !== 'hero' || !isEnemy(victim, attacker)) return;
  for (const tower of state.units) {
    if (tower.type === 'tower' && tower.alive && defendsHero(tower, victim) && inRange(tower, attacker)
      && isEntityVisible(state, tower.team, attacker)) {
      setAttackTarget(tower, attacker.id);
    }
  }
}

export function dropTowerAggro(state, hero) {
  let dropped = false;
  for (const tower of state.units) {
    if (!tower.alive || tower.type !== 'tower' || tower.team === hero.team
      || tower.attackTargetId !== hero.id) continue;
    const creep = nearestEnemyIn(state.creeps, tower, tower.attackRange);
    if (creep) {
      setAttackTarget(tower, creep.id);
      dropped = true;
    }
  }
  return dropped;
}
