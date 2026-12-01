import { distanceBetween } from './movement.js';
import { isStructure } from './structures.js';

export function isEnemy(unit, target) {
  return Boolean(target?.alive && !target.modifiers?.cyclone && target.team !== unit.team);
}

export function canDeny(hero, target) {
  return Boolean(target?.alive && target.type === 'creep'
    && hero.team === target.team && target.hp < target.maxHp / 2);
}

export function isHoverTarget(hero, target) {
  return canDeny(hero, target) || (isEnemy(hero, target)
    && (target.type === 'hero' || target.type === 'creep' || isStructure(target) || target.type === 'ward'));
}

export function inRange(unit, target) {
  return distanceBetween(unit, target) <= unit.attackRange + 1e-8;
}

export function nearestEnemyIn(units, unit, range, qualifies) {
  let nearest;
  for (const target of units) {
    if (!isEnemy(unit, target) || (qualifies && !qualifies(target))) continue;
    const distance = distanceBetween(unit, target);
    if (distance <= range) {
      nearest = target;
      range = distance;
    }
  }
  return nearest;
}

export function setAttackTarget(unit, targetId = null) {
  if (unit.attackTargetId === targetId) return;
  unit.attackTargetId = targetId;
  unit.windupRemaining = null;
}
