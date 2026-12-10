import { estimateRequiemDamage, prepareCast, soulDamage } from './abilities.js';
import { getAttackPoint, magicDamage } from './attributes.js';
import { predictCreepHp } from './botLane.js';
import { getElevation } from './map.js';
import { getAttackDamage, physicalDamage } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { inRange } from './targeting.js';

const RAZES = ['Q', 'W', 'E'];
const headingTo = (from, to) => Math.atan2(to.y - from.y, to.x - from.x);

function hits(hero, angle, cast, target) {
  const dx = target.x - hero.x - Math.cos(angle) * cast.distance;
  const dy = target.y - hero.y - Math.sin(angle) * cast.distance;
  return Math.hypot(dx, dy) <= cast.radius;
}

function damageFor(state, hero, target, cast, stacks = target.modifiers.razeStack?.stacks ?? 0) {
  return magicDamage(target, (cast.damage + stacks * cast.stackDamage) * (1 + (hero.spellAmp ?? 0)))
    + (cast.addsAttack ? physicalDamage(state, target, getAttackDamage(hero) + soulDamage(hero)) : 0);
}

export function createShadowFiendBot(engine, hero, vision, profile) {
  const { state } = engine;
  let nextHarass = -Infinity;
  let aimedCast;

  function aim(slot, target, canHit) {
    const angle = headingTo(hero, target) - hero.angle;
    if (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < .22 && canHit(hero.angle)) {
      return engine.castAbility(hero.id, slot);
    }
    engine.issueFaceCommand(hero.id, target.x, target.y);
    return true;
  }

  function burst(rival, velocity, from = hero) {
    let remainingMana = hero.mana;
    let stacks = rival.modifiers.razeStack?.stacks ?? 0;
    let damage = 0, elapsed = 0;
    const available = RAZES.map((slot) => prepareCast(hero, slot)).filter(Boolean);
    for (let count = 0; count < 3; count++) {
      const cast = available.find((entry) => {
        const time = elapsed + entry.castPoint + .13;
        const point = velocity ? { x: rival.x + velocity.x * time, y: rival.y + velocity.y * time } : rival;
        return remainingMana >= entry.mana
          && Math.abs(distanceBetween(from, point) - entry.distance) < entry.radius - 19;
      });
      if (!cast) break;
      available.splice(available.indexOf(cast), 1);
      remainingMana -= cast.mana;
      elapsed += cast.castPoint + .13;
      damage += damageFor(state, hero, rival, cast, stacks++);
    }
    if (rival.inventory.some((item) => item?.id === 'infused_raindrops' && item.charges > 0 && !item.cooldown)) damage -= 120;
    damage -= (rival.modifiers.fleshHeap?.block ?? 0) * (elapsed / .5);
    if (distanceBetween(from, rival) < hero.attackRange - (velocity ? 40 : 10)
      && getElevation(from.x, from.y) >= getElevation(rival.x, rival.y)) {
      const swing = Math.max(hero.cooldownRemaining, getAttackPoint(hero));
      const flight = hero.projectileSpeed ? distanceBetween(from, rival) / hero.projectileSpeed : 0;
      elapsed += swing + flight;
      if (elapsed < 2.5) damage += physicalDamage(state, rival, getAttackDamage(hero) + soulDamage(hero));
    }
    return { damage, elapsed };
  }

  function use(enemies, rival, { push = false, velocity, lastHit, commit = false } = {}) {
    const distance = rival ? distanceBetween(hero, rival) : Infinity;
    const requiem = distance <= hero.attackRange && hero.souls >= 5 && prepareCast(hero, 'R');
    const locked = rival?.tpChannel || rival?.modifiers.stun || rival?.modifiers.dismembered;
    const requiemDamage = requiem ? magicDamage(rival, estimateRequiemDamage(hero, rival, requiem)) : 0;
    if (requiem && ((locked && distance < 225) || (distance < 150 && rival.hp < rival.maxHp)
      || (distance < 215 && requiemDamage >= rival.hp))
      && engine.castAbility(hero.id, 'R')) return true;

    if (!hero.modifiers.feast && hero.mana >= 180
      && (commit && distance <= hero.attackRange || push && enemies.filter((creep) => inRange(hero, creep)).length >= 2)) {
      if (prepareCast(hero, 'D')) engine.castAbility(hero.id, 'D');
    }

    const razes = RAZES.map((slot) => [slot, prepareCast(hero, slot)]).filter(([, cast]) => cast);
    let best;
    for (const [slot, cast] of razes) {
      const assess = (angle, killOnly = false) => {
        let score = 0;
        for (const creep of enemies) {
          if (!hits(hero, angle, cast, creep)) continue;
          const hp = profile.advanced ? predictCreepHp(state, hero, creep, cast.castPoint, vision, profile.farmPrediction) : creep.hp;
          if (hp > 0 && hp <= damageFor(state, hero, creep, cast) && (creep !== lastHit || creep.kind === 'ranged')) {
            score += creep.kind === 'ranged' ? 45 : 24;
          } else if (push && !killOnly) score += 12;
        }
        return score;
      };
      if (rival && (commit || state.matchTime >= nextHarass)) {
        const turn = headingTo(hero, rival) - hero.angle;
        const turnTime = Math.min(.25, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / hero.turnRate);
        const lead = (cast.castPoint + turnTime) * profile.lead;
        const point = velocity ? { x: rival.x + velocity.x * lead, y: rival.y + velocity.y * lead } : rival;
        const range = distanceBetween(hero, point);
        const angle = headingTo(hero, point);
        if (range > 18 && hits(hero, angle, cast, point)) {
          const damage = damageFor(state, hero, rival, cast);
          const lethal = damage >= rival.hp;
          if (lethal || commit || hero.mana >= cast.mana * (profile.advanced ? 1.65 : 1)) {
            const score = (lethal ? 240 : commit ? 135 : 52) + assess(angle, true)
              - Math.abs(range - cast.distance) * .17;
            if (!best || score > best.score) best = { slot, point, score, onHero: true,
              valid: (facing) => hits(hero, facing, cast, point) };
          }
        }
      }
      const affordableFarm = profile.farmPrediction
        ? hero.abilities.raze >= 3 || hero.mana >= hero.maxMana * (profile.advanced ? .30 : .55)
        : hero.abilities.raze >= 3 && hero.mana > hero.maxMana * .72;
      if (push || affordableFarm) {
        for (const creep of enemies) {
          const score = assess(headingTo(hero, creep));
          if (score > (best?.score ?? 0)) best = { slot, point: creep, score,
            valid: (facing) => assess(facing) >= score };
        }
      }
    }
    if (!best) return false;
    const action = aim(best.slot, best.point, best.valid);
    if (action && best.onHero && hero.casting) {
      aimedCast = hero.casting;
      nextHarass = state.matchTime + profile.harassInterval;
    }
    return action;
  }

  return {
    use, burst,
    followUp(rival, velocity, safe) {
      const stack = rival.modifiers.razeStack;
      if (!stack || stack.stacks >= 2 && !profile.elite || stack.remaining < 1.4 || state.matchTime + .85 < nextHarass
        || velocity && Math.hypot(velocity.x, velocity.y) > 85) return null;
      const distance = distanceBetween(rival, hero);
      if (distance < 1) return null;
      let best, nearest = 150;
      for (const slot of RAZES) {
        const cast = prepareCast(hero, slot);
        if (!cast || hero.mana < cast.mana * 1.65) continue;
        const reach = cast.radius - 19;
        const desired = Math.max(cast.distance - reach, Math.min(cast.distance + reach, distance));
        const step = Math.abs(desired - distance);
        if (step < 14 || step >= nearest) continue;
        const point = {
          x: rival.x + (hero.x - rival.x) * desired / distance,
          y: rival.y + (hero.y - rival.y) * desired / distance,
        };
        if (!safe(point) || !vision.point(point)) continue;
        best = point;
        nearest = step;
      }
      return best;
    },
    siegeBuff() {
      if (!hero.modifiers.feast && prepareCast(hero, 'D')) engine.castAbility(hero.id, 'D');
    },
    cancelMiss(rival, velocity) {
      const cast = aimedCast;
      if (!profile.advanced || !cast || hero.casting !== cast) return false;
      const point = rival && velocity ? {
        x: rival.x + velocity.x * cast.remaining, y: rival.y + velocity.y * cast.remaining,
      } : rival;
      const margin = 17;
      if (point && hits(hero, cast.angle, { ...cast, radius: cast.radius + margin }, point)) return false;
      engine.issueStopCommand(hero.id);
      nextHarass = state.matchTime + profile.think * 3;
      aimedCast = null;
      return true;
    },
    shiftClock(delta) { nextHarass += delta; },
  };
}
