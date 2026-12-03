import { isEntityVisible, isInvisible } from './vision.js';
import { inRange, isEnemy, nearestEnemyIn, setAttackTarget } from './targeting.js';

function defendsHero(tower, victim) {
  return victim?.alive && victim.type === 'hero' && victim.team === tower.team && inRange(tower, victim);
}

export function chooseTowerTarget(state, tower) {
  const current = state.entities[tower.attackTargetId];
  const combatant = (unit) => ['hero', 'creep', 'courier'].includes(unit.type);
  const detectable = (unit) => !isInvisible(unit) || isEntityVisible(state, tower.team, unit);
  if (isEnemy(tower, current) && detectable(current) && (tower.type !== 'fountain' || combatant(current)) && inRange(tower, current)) return current;

  const nearest = (predicate) => nearestEnemyIn(state.units, tower, tower.attackRange + 1e-8, (unit) => detectable(unit) && predicate(unit));
  if (tower.type === 'fountain') return nearest(combatant);
  return nearest((unit) => unit.type === 'hero' && defendsHero(tower, state.entities[unit.attackTargetId]))
    ?? nearest((unit) => unit.attackTargetId === tower.id)
    ?? nearest((unit) => unit.type === 'creep')
    ?? nearest((unit) => unit.type === 'hero')
    ?? nearest((unit) => unit.type === 'courier');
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
