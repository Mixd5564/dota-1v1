import { isItemEnabled } from '../config.js';
import { distanceBetween } from '../movement.js';
import { isEntityVisible, isPointVisible } from '../vision.js';
import { canCastPudge, firstHookHit, getPudgeAbilityStats } from './pudgeCombat.js';

const LEAD = { easy: 0, medium: .55, hard: .85, unfair: 1 };
const RETRY = { easy: 4, medium: 2, hard: .9, unfair: .45 };

export function createPudgeBotSkills(engine, hero, rival, safe) {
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
      unit === target || isEntityVisible(state, hero.team, unit));
    if (hit.target && hit.target !== target) return false;
    return engine.issueHookCommand(hero.id, x, y);
  }

  function rot(visible, health, force = false) {
    const stats = getPudgeAbilityStats(hero, 'W');
    const contact = visible && distanceBetween(hero, rival) < stats.radius;
    const pulled = visible && state.hooks.some((shot) => shot.casterId === hero.id && shot.targetId === rival.id);
    const active = health >= .23 && (contact || pulled || force);
    if (active !== Boolean(hero.modifiers.rot)) engine.castAbility(hero.id, 'W');
  }

  return {
    rot,
    hookRune(rune) { return advanced && distanceBetween(hero, rune) > 85 && hook(rune); },
    shiftClock(delta) { nextHook += delta; if (observed) observed.time += delta; },
    attack(visible, health, retreating) {
      if (hero.casting) { rot(visible, health, true); return true; }
      rot(visible, health);
      if (!visible) { observed = null; return false; }
      const separation = distanceBetween(hero, rival);
      const ult = getPudgeAbilityStats(hero, 'R');
      const near = separation <= getPudgeAbilityStats(hero, 'W').radius;
      const observation = { x: rival.x, y: rival.y, time: state.matchTime };
      if ((near || hero.modifiers.rot) && !hero.modifiers.fleshHeap && health > .14) engine.castAbility(hero.id, 'E');
      if (separation <= ult.range && canCastPudge(state, hero, 'R', ult) && engine.issueDismemberCommand(rival.id, hero.id)) {
        rot(true, health, true);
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
          rot(true, health, true);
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

export function visibleIncomingHook(state, hero, rival) {
  return state.hooks.find((hook) => {
    if (hook.casterId !== rival.id || hook.returning) return false;
    if (!isEntityVisible(state, hero.team, rival) && !isPointVisible(state, hero.team, hook.x, hook.y)) return false;
    const x = hero.x - hook.x, y = hero.y - hook.y;
    const cos = Math.cos(hook.angle), sin = Math.sin(hook.angle);
    const along = x * cos + y * sin;
    return along > 0 && along < Math.min(hook.range - hook.distance + 60, 490)
      && Math.abs(x * sin - y * cos) < hook.radius + hero.radius + 25;
  });
}
