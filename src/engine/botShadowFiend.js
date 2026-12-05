import { estimateRequiemDamage, prepareCast, soulDamage } from './abilities.js';
import { magicDamage } from './attributes.js';
import { predictCreepHp } from './botLane.js';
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
  return magicDamage(target, cast.damage + stacks * cast.stackDamage)
    + (cast.addsAttack ? physicalDamage(state, target, getAttackDamage(hero) + soulDamage(hero)) : 0);
}

export function createShadowFiendBot(engine, hero, vision, profile) {
  const { state } = engine;
  let nextHarass = -Infinity;

  function aim(slot, target, canHit) {
    const angle = headingTo(hero, target) - hero.angle;
    if (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < .22 && canHit(hero.angle)) {
      return engine.castAbility(hero.id, slot);
    }
    engine.issueFaceCommand(hero.id, target.x, target.y);
    return true;
  }

  function use(enemies, rival, { retreat = false, push = false, velocity, lastHit } = {}) {
    const distance = rival ? distanceBetween(hero, rival) : Infinity;
    const requiem = distance <= hero.attackRange && hero.souls >= 5 && prepareCast(hero, 'R');
    const locked = rival?.tpChannel || rival?.modifiers.stun || rival?.modifiers.dismembered;
    const requiemDamage = requiem ? magicDamage(rival, estimateRequiemDamage(hero, rival, requiem)) : 0;
    if (requiem && ((locked && distance < 225) || (distance < 150 && rival.hp < rival.maxHp)
      || (distance < 215 && requiemDamage >= rival.hp))
      && engine.castAbility(hero.id, 'R')) return true;

    if (!retreat && !hero.modifiers.feast && hero.mana >= 150
      && (distance <= hero.attackRange + 100 || enemies.filter((creep) => inRange(hero, creep)).length >= 2)) {
      if (prepareCast(hero, 'D')) engine.castAbility(hero.id, 'D');
    }

    const razes = RAZES.map((slot) => [slot, prepareCast(hero, slot)]).filter(([, cast]) => cast);
    let best;
    for (const [slot, cast] of razes) {
      const assess = (angle, killOnly = false) => {
        let score = 0;
        if (retreat) return score;
        for (const creep of enemies) {
          if (!hits(hero, angle, cast, creep)) continue;
          const hp = profile.advanced ? predictCreepHp(state, hero, creep, cast.castPoint, vision, profile.farmPrediction) : creep.hp;
          if (hp > 0 && hp <= damageFor(state, hero, creep, cast) && (creep !== lastHit || creep.kind === 'ranged')) {
            score += creep.kind === 'ranged' ? 45 : 24;
          } else if (push && !killOnly) score += 12;
        }
        return score;
      };
      if (rival) {
        const lead = cast.castPoint * profile.lead;
        const point = velocity ? { x: rival.x + velocity.x * lead, y: rival.y + velocity.y * lead } : rival;
        const range = distanceBetween(hero, point);
        const angle = headingTo(hero, point);
        if (range > 18 && hits(hero, angle, cast, point)) {
          const damage = damageFor(state, hero, rival, cast);
          const stacks = rival.modifiers.razeStack?.stacks ?? 0;
          let combo = damage, mana = cast.mana, comboStacks = stacks;
          for (const [otherSlot, other] of razes) {
            if (otherSlot === slot || mana + other.mana > hero.mana
              || Math.abs(range - other.distance) > other.radius + (profile.elite ? 115 : 55)) continue;
            mana += other.mana;
            combo += damageFor(state, hero, rival, other, ++comboStacks);
          }
          const lethal = damage >= rival.hp;
          const followUp = profile.advanced && combo >= rival.hp && hero.hp > hero.maxHp * .34;
          if (lethal || followUp || state.matchTime >= nextHarass) {
            const score = (lethal ? 240 : followUp ? 135 : 61) + assess(angle, true)
              - Math.abs(range - cast.distance) * .17;
            if (!best || score > best.score) best = { slot, point, score, onHero: true,
              valid: (facing) => hits(hero, facing, cast, point) };
          }
        }
      }
      if (!retreat && (push || hero.mana >= hero.maxMana * (profile.advanced ? .30 : .55))) {
        for (const creep of enemies) {
          const score = assess(headingTo(hero, creep));
          if (score > (best?.score ?? 0)) best = { slot, point: creep, score,
            valid: (facing) => assess(facing) >= score };
        }
      }
    }
    if (!best) return false;
    const action = aim(best.slot, best.point, best.valid);
    if (action && best.onHero && hero.casting) nextHarass = state.matchTime + profile.harassInterval;
    return action;
  }

  return { use, shiftClock(delta) { nextHarass += delta; } };
}
