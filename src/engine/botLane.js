import { getAttackPoint } from './attributes.js';
import { attackDamageAgainst } from './combat.js';
import { getMoveSpeed, physicalDamage, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { canDeny, inRange } from './targeting.js';

export function predictCreepHp(state, hero, creep, time, vision, prediction) {
  let hp = creep.hp;
  for (const shot of state.projectiles) {
    if (shot.targetId !== creep.id || shot.attackerId === hero.id || shot.isMiss || !vision.point(shot)) continue;
    if ((distanceBetween(shot, creep) - creep.radius) / shot.speed <= time) hp -= physicalDamage(state, creep, shot.damage);
  }
  if (prediction < 2) return hp;
  for (const unit of state.units) {
    if (unit === hero || !unit.alive || unit.attackTargetId !== creep.id || !inRange(unit, creep) || !vision.unit(unit)) continue;
    const flight = unit.projectileSpeed ? Math.max(0, distanceBetween(unit, creep) - creep.radius) / unit.projectileSpeed : 0;
    const launch = Math.max(unit.cooldownRemaining, unit.windupRemaining ?? getAttackPoint(unit));
    if ((unit.windupRemaining != null || unit.type === 'tower' || prediction >= 3) && launch + flight <= time) {
      hp -= physicalDamage(state, creep, attackDamageAgainst(unit, creep));
      if (prediction >= 3 && launch + flight + unit.attackCooldown <= time) {
        hp -= physicalDamage(state, creep, attackDamageAgainst(unit, creep));
      }
    }
  }
  return hp;
}

export function createBotLane(state, hero, vision, profile) {
  let denyAt = -Infinity;

  function candidate(creeps, deny, canAttack) {
    let best;
    for (const creep of creeps) {
      if (!canAttack(creep) || deny && !canDeny(hero, creep)) continue;
      const distance = distanceBetween(hero, creep);
      const reach = profile.farmPrediction || hero.projectileSpeed ? profile.farmReach : 0;
      if (distance > hero.attackRange + reach) continue;
      const approach = Math.max(0, distance - hero.attackRange);
      const flight = hero.projectileSpeed ? Math.max(0, distance - approach - creep.radius) / hero.projectileSpeed : 0;
      const angle = Math.atan2(creep.y - hero.y, creep.x - hero.x) - hero.angle;
      const turn = Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) / hero.turnRate;
      const swing = hero.attackTargetId === creep.id ? hero.windupRemaining ?? getAttackPoint(hero) : getAttackPoint(hero);
      const impact = Math.max(turn + approach / toWorldSpeed(getMoveSpeed(hero)) + swing, hero.cooldownRemaining) + flight;
      const hp = profile.farmPrediction ? predictCreepHp(state, hero, creep, impact, vision, profile.farmPrediction) : creep.hp;
      if (hp <= 0 || hp > physicalDamage(state, creep, attackDamageAgainst(hero, creep)) * profile.farmMargin) continue;
      if (profile.elite && state.projectiles.some((shot) => shot.attackerId === hero.id && shot.targetId === creep.id
        && !shot.isMiss && physicalDamage(state, creep, shot.damage) >= hp)) continue;
      const priority = impact - (profile.advanced && creep.kind === 'ranged' ? .19 : 0);
      if (!best || priority < best.priority) best = { target: creep, priority };
    }
    return best?.target;
  }

  return {
    lastHit: (enemies, canAttack) => candidate(enemies, false, canAttack),
    approaching(enemies, canAttack) {
      if (!profile.advanced && (!profile.farmPrediction || hero.projectileSpeed)) return null;
      let best, priority = Infinity;
      for (const creep of enemies) {
        if (!canAttack(creep) || distanceBetween(hero, creep) > hero.attackRange + 215
          || creep.hp <= physicalDamage(state, creep, attackDamageAgainst(hero, creep))) continue;
        const damage = physicalDamage(state, creep, attackDamageAgainst(hero, creep));
        const horizon = [0.8, 1.15, 1.5].find((time) => predictCreepHp(state, hero, creep, time, vision, profile.farmPrediction) <= damage);
        const order = (horizon ?? Infinity) - (creep.kind === 'ranged' ? .22 : 0);
        if (order < priority) { best = creep; priority = order; }
      }
      return best;
    },
    deny(allies, canAttack) {
      if (state.matchTime < denyAt) {
        return candidate(allies.filter((creep) => creep.id === hero.attackTargetId), true, canAttack);
      }
      const target = candidate(allies, true, canAttack);
      if (target && hero.attackTargetId !== target.id) denyAt = state.matchTime + profile.denyInterval;
      return target;
    },
    shiftClock(delta) { denyAt += delta; },
  };
}
