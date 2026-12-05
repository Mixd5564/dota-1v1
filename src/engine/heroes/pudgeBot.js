import { isItemEnabled } from '../config.js';
import { magicDamage } from '../attributes.js';
import { attackDamageAgainst } from '../combat.js';
import { physicalDamage } from '../modifiers.js';
import { distanceBetween } from '../movement.js';
import { canCastPudge, firstHookHit, getPudgeAbilityStats } from './pudgeCombat.js';

export function createPudgeBotSkills(engine, hero, safe, canAdvance, vision, profile) {
  const { state } = engine;
  const { advanced, elite } = profile;
  let nextHook = -Infinity;

  function hookPoint(target, velocity) {
    const stats = getPudgeAbilityStats(hero, 'Q');
    const distance = distanceBetween(hero, target);
    if (distance > stats.range || !canCastPudge(state, hero, 'Q', stats)) return false;
    let { x, y } = target;
    if (velocity && profile.lead) {
      const factor = profile.lead / stats.speed;
      const time = Math.hypot(x + velocity.x * distance * factor - hero.x,
        y + velocity.y * distance * factor - hero.y) * factor;
      x += velocity.x * time;
      y += velocity.y * time;
    }
    const ray = { x: hero.x, y: hero.y, angle: Math.atan2(y - hero.y, x - hero.x), radius: stats.radius };
    const reach = Math.hypot(x - hero.x, y - hero.y);
    if (reach > stats.range || !safe({ x, y })) return false;
    const hit = firstHookHit(state, hero, ray, Math.max(0, reach - stats.radius - (target.radius ?? 0)),
      (unit) => unit !== target && vision.unit(unit));
    if (hit.target) return false;
    return { x, y, elapsed: reach / stats.speed };
  }

  function hook(target, velocity) {
    const point = hookPoint(target, velocity);
    return Boolean(point && engine.issueHookCommand(hero.id, point.x, point.y));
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
    secureRangedCreep(creep) {
      return Boolean(elite && creep && hero.mana >= getPudgeAbilityStats(hero, 'Q').mana + 65 && hook(creep));
    },
    guard() {
      if (!hero.modifiers.fleshHeap) engine.castAbility(hero.id, 'E');
    },
    burst(rival, velocity, from = hero) {
      const separation = distanceBetween(from, rival);
      const close = separation < hero.attackRange - 12;
      const point = from === hero ? hookPoint(rival, velocity) : null;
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
    shiftClock(delta) { nextHook += delta; },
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
        if (hook(rival, velocity)) return true;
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
