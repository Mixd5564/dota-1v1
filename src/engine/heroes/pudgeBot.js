import { isItemEnabled } from '../config.js';
import { magicDamage } from '../attributes.js';
import { attackDamageAgainst } from '../combat.js';
import { physicalDamage } from '../modifiers.js';
import { distanceBetween } from '../movement.js';
import { inRange } from '../targeting.js';
import { PUDGE_SPELLS } from './pudge.js';
import { canCastPudge, firstHookHit, getPudgeAbilityStats } from './pudgeCombat.js';

export function createPudgeBotSkills(engine, hero, safe, canAdvance, vision, profile) {
  const { state } = engine;
  const { advanced, elite } = profile;
  const hookWindup = advanced ? .23 : 0;
  let nextHook = -Infinity, windingHook, rotPulse;

  function hookPoint(target, velocity, delay = 0) {
    const stats = getPudgeAbilityStats(hero, 'Q');
    const distance = distanceBetween(hero, target);
    if (distance > stats.range || !canCastPudge(state, hero, 'Q', stats)) return false;
    let { x, y } = target;
    if (velocity && profile.lead) {
      let time = delay + distance / stats.speed;
      for (let iteration = 0; iteration < 3; iteration++) {
        x = target.x + velocity.x * time * profile.lead;
        y = target.y + velocity.y * time * profile.lead;
        time = delay + Math.hypot(x - hero.x, y - hero.y) / stats.speed;
      }
    }
    const ray = { x: hero.x, y: hero.y, angle: Math.atan2(y - hero.y, x - hero.x), radius: stats.radius };
    const reach = Math.hypot(x - hero.x, y - hero.y);
    if (reach > stats.range || !safe({ x, y })) return false;
    const hit = firstHookHit(state, hero, ray, Math.max(0, reach - stats.radius - (target.radius ?? 0)),
      (unit) => unit !== target && vision.unit(unit));
    if (hit.target) return false;
    return { x, y, elapsed: reach / stats.speed };
  }

  function hook(target, velocity, windup = false) {
    const point = hookPoint(target, velocity, windup ? hookWindup : 0);
    if (!point) return false;
    if (!windup) return engine.issueHookCommand(hero.id, point.x, point.y);
    windingHook = { targetId: target.id, point, launchAt: state.matchTime + hookWindup };
    hero.hookPreparingAt = state.matchTime;
    engine.issueFaceCommand(hero.id, point.x, point.y);
    return true;
  }

  function rot(target, health, force = false) {
    const stats = getPudgeAbilityStats(hero, 'W');
    const contact = target && distanceBetween(hero, target) < stats.radius;
    const pulled = target && state.hooks.some((shot) => shot.casterId === hero.id && shot.targetId === target.id);
    const active = health >= (target?.type === 'neutral' || target?.type === 'creep' ? .52 : .25)
      && (contact || pulled || force || hero.casting?.kind === 'dismember');
    if (active !== Boolean(hero.modifiers.rot)) engine.castAbility(hero.id, 'W');
  }

  return {
    rot,
    reset() {
      windingHook = rotPulse = null;
      delete hero.hookPreparingAt;
    },
    finishHook(rival, velocity, safeToCast) {
      if (!windingHook) return false;
      const { targetId, point, launchAt } = windingHook;
      const stats = getPudgeAbilityStats(hero, 'Q');
      const remaining = launchAt - state.matchTime;
      const predicted = safeToCast && rival?.id === targetId && hookPoint(rival, velocity, Math.max(0, remaining));
      const angle = Math.atan2(point.y - hero.y, point.x - hero.x);
      const across = predicted && Math.abs((predicted.x - hero.x) * Math.sin(angle) - (predicted.y - hero.y) * Math.cos(angle));
      if (!predicted || across > stats.radius + rival.radius || !hero.faceTarget
        && Math.abs(Math.atan2(Math.sin(angle - hero.angle), Math.cos(angle - hero.angle))) > .1) {
        windingHook = null;
        delete hero.hookPreparingAt;
        engine.issueStopCommand(hero.id);
        return true;
      }
      if (remaining > 0) return true;
      windingHook = null;
      delete hero.hookPreparingAt;
      return engine.issueHookCommand(hero.id, predicted.x, predicted.y);
    },
    farmWithRot(creeps, health) {
      if (health < .59 || !hero.abilities.rot) return false;
      const { radius, dps } = getPudgeAbilityStats(hero, 'W');
      const tick = PUDGE_SPELLS.rot.tick;
      const candidate = (creep) => {
        const damage = physicalDamage(state, creep, attackDamageAgainst(hero, creep));
        return creep.hp > damage && creep.hp <= damage + magicDamage(creep, dps * tick * 2)
          && inRange(hero, creep) && distanceBetween(hero, creep) < radius;
      };
      if (rotPulse && state.matchTime >= rotPulse.until) {
        rot(null, health);
        rotPulse = null;
        return false;
      }
      const creep = rotPulse ? creeps.find((unit) => unit.id === rotPulse.id && candidate(unit)) : creeps.find(candidate);
      if (!creep || hero.cooldownRemaining > tick * 2) {
        if (rotPulse) rot(null, health);
        rotPulse = null;
        return false;
      }
      if (!rotPulse) {
        rotPulse = { id: creep.id, until: state.matchTime + tick * 2 + profile.think };
        rot(creep, health);
      }
      return true;
    },
    secureRangedCreep(creep) {
      return Boolean(elite && creep && hero.mana >= getPudgeAbilityStats(hero, 'Q').mana + 65 && hook(creep));
    },
    secureNeutral(unit) {
      const distance = distanceBetween(hero, unit);
      return advanced && distance > hero.attackRange + 45
        && hero.mana >= getPudgeAbilityStats(hero, 'Q').mana + 75 && hook(unit);
    },
    guard() {
      if (!hero.modifiers.fleshHeap) engine.castAbility(hero.id, 'E');
    },
    burst(rival, velocity, from = hero) {
      const separation = distanceBetween(from, rival);
      const close = separation < hero.attackRange - 12;
      const point = from === hero ? hookPoint(rival, velocity, hookWindup) : null;
      const hook = getPudgeAbilityStats(hero, 'Q');
      const ult = getPudgeAbilityStats(hero, 'R');
      const rot = getPudgeAbilityStats(hero, 'W');
      const canChannel = (close || point) && canCastPudge(state, hero, 'R', ult)
        && hero.mana >= ult.mana + (point && !close ? hook.mana : 0);
      const controlledTime = canChannel ? ult.duration : 0;
      const damage = (point && !close ? hook.damage : 0)
        + (close || point ? physicalDamage(state, rival, attackDamageAgainst(hero, rival)) : 0)
        + magicDamage(rival, (controlledTime * (ult.dps + (rot.rank ? rot.dps : 0))) * (1 + (hero.spellAmp ?? 0)));
      return { damage, elapsed: .6 + controlledTime + (point?.elapsed ?? 0) };
    },
    hookRune(rune) { return advanced && distanceBetween(hero, rune) > 85 && hook(rune); },
    shiftClock(delta) {
      nextHook += delta;
      if (windingHook) windingHook.launchAt += delta;
      if (hero.hookPreparingAt != null) hero.hookPreparingAt += delta;
      if (rotPulse) rotPulse.until += delta;
    },
    attack(rival, health, retreating, velocity, commit = false) {
      rot(retreating ? null : rival, health);
      if (!rival) return false;
      const separation = distanceBetween(hero, rival);
      const ult = getPudgeAbilityStats(hero, 'R');
      const near = separation <= getPudgeAbilityStats(hero, 'W').radius;
      if ((near || hero.modifiers.rot) && !hero.modifiers.fleshHeap && health > .14) engine.castAbility(hero.id, 'E');
      if (separation <= ult.range && canCastPudge(state, hero, 'R', ult) && engine.issueDismemberCommand(rival.id, hero.id)) {
        rot(rival, health, true);
        return true;
      }
      if (advanced && rival.casting?.slot === 'R' && !rival.casting.kind && !hero.hookInFlight) {
        const cyclone = hero.inventory.findIndex((item) => item?.id === 'cyclone' && isItemEnabled(item) && !item.cooldown);
        if (cyclone >= 0 && engine.issueCycloneCommand(cyclone, rival.id, hero.id)) {
          return true;
        }
      }
      if (commit && !retreating && advanced && !hero.hookInFlight && separation > ult.range + 40 && separation <= 650
        && health >= .6 && canCastPudge(state, hero, 'R', ult)) {
        const blink = hero.inventory.findIndex((item) => item?.id === 'blink_dagger' && isItemEnabled(item) && !item.cooldown);
        const f = Math.max(0, 1 - 52 / separation);
        const point = { x: hero.x + (rival.x - hero.x) * f, y: hero.y + (rival.y - hero.y) * f };
        if (blink >= 0 && canAdvance(point) && engine.issueBlinkCommand(blink, point.x, point.y, hero.id)) {
          engine.issueDismemberCommand(rival.id, hero.id);
          rot(rival, health, true);
          return true;
        }
      }
      const lethal = getPudgeAbilityStats(hero, 'Q').damage >= rival.hp;
      if (state.matchTime >= nextHook && (lethal || separation > (advanced ? 120 : 180)) && !retreating
        && (health > .39 || lethal || elite && separation > 420) && (commit || lethal || hero.mana >= 125)) {
        nextHook = state.matchTime + profile.hookInterval;
        if (hook(rival, velocity, advanced)) return true;
      }
      return false;
    },
  };
}

export function visibleIncomingHook(state, hero, rivalId, vision) {
  return state.hooks.find((hook) => {
    if (hook.casterId !== rivalId || hook.returning || !vision.point(hook)) return false;
    const x = hero.x - hook.x, y = hero.y - hook.y;
    const cos = Math.cos(hook.angle), sin = Math.sin(hook.angle);
    const along = x * cos + y * sin;
    return along > 0 && along < Math.min(hook.range - hook.distance + 60, 490)
      && Math.abs(x * sin - y * cos) < hook.radius + hero.radius + 25;
  });
}
