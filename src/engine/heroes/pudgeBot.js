import { isItemEnabled } from '../config.js';
import { distanceBetween } from '../movement.js';
import { canCastPudge, firstHookHit, getPudgeAbilityStats } from './pudgeCombat.js';

const LEAD = { easy: 0, medium: .55, hard: .85, unfair: 1 };
const RETRY = { easy: 4, medium: 2, hard: .9, unfair: .45 };

export function createPudgeBotSkills(engine, hero, safe, vision) {
  const { state } = engine;
  const difficulty = state.botDifficulty;
  const advanced = difficulty === 'hard' || difficulty === 'unfair';
  let observed, nextHook = -Infinity;

  function hook(target, lead = false) {
    const stats = getPudgeAbilityStats(hero, 'Q');
    const distance = distanceBetween(hero, target);
    if (distance > stats.range || !canCastPudge(state, hero, 'Q', stats)) return false;
    let { x, y } = target;
    const dt = state.matchTime - (observed?.time ?? state.matchTime);
    if (lead && dt > 0 && dt < .85 && distanceBetween(target, observed) < 280 * dt) {
      const prediction = distance / stats.speed * LEAD[difficulty] / dt;
      x += (target.x - observed.x) * prediction;
      y += (target.y - observed.y) * prediction;
    }
    const ray = { x: hero.x, y: hero.y, angle: Math.atan2(y - hero.y, x - hero.x), radius: stats.radius };
    const hit = firstHookHit(state, hero, ray, Math.min(stats.range, distance), (unit) =>
      unit === target || vision.unit(unit));
    if (hit.target && hit.target !== target) return false;
    return engine.issueHookCommand(hero.id, x, y);
  }

  function rot(target, health, force = false) {
    const stats = getPudgeAbilityStats(hero, 'W');
    const contact = target && distanceBetween(hero, target) < stats.radius;
    const pulled = target && state.hooks.some((shot) => shot.casterId === hero.id && shot.targetId === target.id);
    const active = health >= (target?.type === 'neutral' ? .43 : .25) && (contact || pulled || force);
    if (active !== Boolean(hero.modifiers.rot)) engine.castAbility(hero.id, 'W');
  }

  return {
    rot,
    hookRune(rune) { return advanced && distanceBetween(hero, rune) > 85 && hook(rune); },
    shiftClock(delta) { nextHook += delta; if (observed) observed.time += delta; },
    attack(rival, health, retreating) {
      rot(rival, health);
      if (!rival) { observed = null; return false; }
      const separation = distanceBetween(hero, rival);
      const ult = getPudgeAbilityStats(hero, 'R');
      const near = separation <= getPudgeAbilityStats(hero, 'W').radius;
      const observation = { x: rival.x, y: rival.y, time: state.matchTime };
      if ((near || hero.modifiers.rot) && !hero.modifiers.fleshHeap && health > .14) engine.castAbility(hero.id, 'E');
      if (separation <= ult.range && canCastPudge(state, hero, 'R', ult) && engine.issueDismemberCommand(rival.id, hero.id)) {
        rot(rival, health, true);
        observed = observation;
        return true;
      }
      if (advanced && rival.casting?.slot === 'R' && !rival.casting.kind && !hero.hookInFlight) {
        const cyclone = hero.inventory.findIndex((item) => item?.id === 'cyclone' && isItemEnabled(item) && !item.cooldown);
        if (cyclone >= 0 && engine.issueCycloneCommand(cyclone, rival.id, hero.id)) {
          observed = observation;
          return true;
        }
      }
      if (!retreating && advanced && !hero.hookInFlight && separation > ult.range + 40 && separation <= 650
        && health >= .6 && canCastPudge(state, hero, 'R', ult)) {
        const blink = hero.inventory.findIndex((item) => item?.id === 'blink_dagger' && isItemEnabled(item) && !item.cooldown);
        const f = Math.max(0, 1 - 52 / separation);
        const point = { x: hero.x + (rival.x - hero.x) * f, y: hero.y + (rival.y - hero.y) * f };
        if (blink >= 0 && safe(point) && engine.issueBlinkCommand(blink, point.x, point.y, hero.id)) {
          engine.issueDismemberCommand(rival.id, hero.id);
          rot(rival, health, true);
          observed = observation;
          return true;
        }
      }
      if (state.matchTime >= nextHook && separation > (advanced ? 120 : 180) && !retreating) {
        nextHook = state.matchTime + RETRY[difficulty];
        if (hook(rival, true)) { observed = observation; return true; }
      }
      observed = observation;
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
