import { getAttribute } from '../attributes.js';
import { hasActiveScepter, isWtfMode } from '../config.js';
import { chargeEnergyItem } from '../items.js';
import { breakInvisibility, getCooldown, getManaCost, restoreHealth } from '../modifiers.js';
import { clearPath, distanceBetween } from '../movement.js';
import { pickupRune } from '../runes.js';
import { queueSound } from '../soundEvents.js';
import { getTalentBonus } from '../talents.js';
import { isEnemy, setAttackTarget } from '../targeting.js';
import { endDismember, interruptChannels } from '../channels.js';
import { queueVisual } from '../visualEvents.js';
import { isEntityVisible } from '../vision.js';
import { isPudge, PUDGE, PUDGE_SPELLS } from './pudge.js';

const EPS = 1e-8;
export const isRestrained = (unit) => Boolean(unit.modifiers.hookPull || unit.modifiers.dismembered);
const isDisabled = (unit) => isRestrained(unit) || unit.modifiers.fear || unit.modifiers.cyclone || unit.modifiers.stun;
const hookable = (unit, caster) => unit.alive && unit !== caster && !unit.modifiers.cyclone
  && (unit.type === 'creep' || unit.type === 'neutral' || unit.type === 'hero' && unit.team !== caster.team);

export function getPudgeAbilityStats(hero, slot) {
  const ability = PUDGE.abilities[slot];
  if (!ability) return null;
  const rank = hero.abilities[ability.key] ?? 0;
  const i = Math.max(0, rank - 1);
  const { hook, rot, fleshHeap, dismember } = PUDGE_SPELLS;
  const base = { rank, maxRank: slot === 'R' ? 3 : 4, castPoint: 0 };
  if (slot === 'Q') return {
    ...base, range: hook.range[i], radius: hook.radius, speed: hook.speed,
    damage: hook.damage[i] + getTalentBonus(hero, 'hookDamage'), mana: getManaCost(hero, hook.mana),
    cooldown: getCooldown(hero, hook.cooldown[i] - getTalentBonus(hero, 'hookCooldown')),
  };
  if (slot === 'W') {
    const scepter = hasActiveScepter(hero) ? PUDGE.aghanim.scepter : null;
    return {
      ...base, radius: rot.radius + (scepter?.extraRadius ?? 0),
      dps: rot.dps[i] + (scepter?.extraDps ?? 0), slow: rot.slow[i] + getTalentBonus(hero, 'rotSlow'),
      healReduction: scepter?.healReduction ?? 0, mana: 0, cooldown: 0,
    };
  }
  if (slot === 'E') return {
    ...base, duration: fleshHeap.duration, block: fleshHeap.block[i] * (1 + getTalentBonus(hero, 'graftAndHeap')),
    mana: getManaCost(hero, fleshHeap.mana[i]), cooldown: getCooldown(hero, fleshHeap.cooldown[i]),
  };
  const shard = hero.hasAghsShard ? PUDGE.aghanim.shard : null;
  const bonusTime = getTalentBonus(hero, 'dismemberDuration');
  const strengthScale = dismember.strength[i];
  return {
    ...base, range: dismember.range + (shard?.extraRange ?? 0),
    duration: dismember.duration + bonusTime, creepDuration: dismember.creepDuration + bonusTime,
    strengthScale,
    dps: (dismember.dps[i] + strengthScale * getAttribute(hero, 'str').total) * (1 + getTalentBonus(hero, 'dismemberDamage')),
    mana: getManaCost(hero, dismember.mana[i]), cooldown: getCooldown(hero, dismember.cooldown[i] - (shard?.cooldownReduction ?? 0)),
  };
}

export function canCastPudge(state, hero, slot, stats = getPudgeAbilityStats(hero, slot)) {
  if (!hero.alive || !stats?.rank || isDisabled(hero)) return false;
  if (slot !== 'W' && (hero.casting || hero.tpChannel)) return false;
  if (slot === 'Q' && hero.hookInFlight) return false;
  return isWtfMode(state, hero) || (hero.mana >= stats.mana && !(hero.abilityCooldowns[slot] > EPS));
}

export function canDismemberTarget(state, hero, target) {
  return isEnemy(hero, target) && !target.modifiers.cyclone
    && ['hero', 'creep', 'neutral'].includes(target.type) && isEntityVisible(state, hero.team, target);
}

function interrupt(state, target) {
  if (target.type === 'hero') {
    interruptChannels(state, target);
    target.faceTarget = target.runeTargetId = target.wardOrder = target.treeOrder = target.itemOrder = null;
    target.dismemberOrder = target.joystick = null;
    target.holdPosition = target.directionalMove = target.attackMove = false;
    if (target === state.hero) state.attackMove = false;
  }
  setAttackTarget(target);
  if (target.waypoints) clearPath(target);
  target.targetX = target.x;
  target.targetY = target.y;
}

export function castPudge(state, hero, slot, target, halt) {
  const stats = getPudgeAbilityStats(hero, slot);
  if (!canCastPudge(state, hero, slot, stats)) return false;
  if (slot === 'Q' && (!Number.isFinite(target?.x) || !Number.isFinite(target?.y))) return false;
  if (slot === 'R' && (!canDismemberTarget(state, hero, target) || distanceBetween(hero, target) > stats.range + EPS)) return false;
  const mana = isWtfMode(state, hero) ? 0 : stats.mana;
  hero.mana -= mana;
  hero.abilityCooldowns[slot] = isWtfMode(state, hero) ? 0 : stats.cooldown;
  if (slot === 'W') {
    if (hero.modifiers.rot) delete hero.modifiers.rot;
    else {
      breakInvisibility(hero);
      hero.modifiers.rot = { permanent: true, elapsed: 0, radius: stats.radius };
    }
    return true;
  }
  chargeEnergyItem(state, hero);
  breakInvisibility(hero);
  if (slot === 'E') {
    hero.modifiers.fleshHeap = { remaining: stats.duration, duration: stats.duration, block: stats.block };
    queueSound(state, 'flesh_heap', hero);
    return true;
  }
  halt(hero);
  const dx = target.x - hero.x, dy = target.y - hero.y;
  if (dx || dy) hero.angle = Math.atan2(dy, dx);
  if (slot === 'Q') {
    state.matchStats[hero.team].hookCasts++;
    const hook = {
      id: ++state.hookSequence, casterId: hero.id, team: hero.team, x: hero.x, y: hero.y,
      originX: hero.x, originY: hero.y, angle: hero.angle, distance: 0, returning: false,
      range: stats.range, radius: stats.radius, speed: stats.speed, damage: stats.damage, mana,
    };
    state.hooks.push(hook);
    hero.hookInFlight = true;
    hero.hookLaunchedAt = state.matchTime;
    queueSound(state, 'hook_launch', hero);
  } else {
    interrupt(state, target);
    const duration = target.type === 'hero' ? stats.duration : stats.creepDuration;
    hero.casting = { kind: 'dismember', slot: 'R', targetId: target.id, remaining: duration,
      duration, castPoint: duration, elapsed: 0, dps: stats.dps, angle: hero.angle };
    hero.channelTargetId = target.id;
    target.modifiers.dismembered = { permanent: true, attackerId: hero.id, duration, remaining: duration };
    queueSound(state, 'dismember', hero);
  }
  return true;
}

// First intersection along the swept hook head, measured from the start of this segment.
function collision(hook, unit, reach) {
  const dx = unit.x - hook.x, dy = unit.y - hook.y;
  const cos = Math.cos(hook.angle), sin = Math.sin(hook.angle);
  const radius = hook.radius + (unit.radius ?? 0);
  const across = dx * sin - dy * cos;
  if (Math.abs(across) > radius) return Infinity;
  const half = Math.sqrt(radius * radius - across * across);
  const along = dx * cos + dy * sin;
  return along + half < 0 || along - half > reach ? Infinity : Math.max(0, along - half);
}

export function firstHookHit(state, caster, hook, length, filter = () => true) {
  let first = null, distance = Infinity;
  for (const list of [state.units, state.runes]) {
    for (const unit of list) {
      if (!unit || (list === state.units ? !hookable(unit, caster) : state.hooks.some((shot) => shot.runeId === unit.id))
        || !filter(unit)) continue;
      const hit = collision(hook, unit, length);
      if (hit < distance) {
        first = unit;
        distance = hit;
      }
    }
  }
  return { target: first, distance };
}

function displace(unit, x, y) {
  unit.x = unit.targetX = x;
  unit.y = unit.targetY = y;
}

function advanceHook(state, hook, dt, damage, kill) {
  const caster = state.entities[hook.casterId];
  const directionX = Math.cos(hook.angle), directionY = Math.sin(hook.angle);
  const delta = hook.speed * dt;
  if (!hook.returning) {
    const reach = Math.min(delta, hook.range - hook.distance);
    const { target, distance } = firstHookHit(state, caster, hook, reach);
    hook.distance += target ? distance : reach;
    hook.x = hook.originX + directionX * hook.distance;
    hook.y = hook.originY + directionY * hook.distance;
    if (target) {
      hook.latchDistance = hook.distance;
      hook.offsetX = target.x - hook.x;
      hook.offsetY = target.y - hook.y;
      const rune = state.runes.includes(target);
      queueVisual(state, rune ? 'hook_rune' : 'hook_hit', hook);
      queueSound(state, 'hook_hit', hook);
      if (rune) hook.runeId = target.id;
      else if (target.type !== 'hero' && target.team !== caster.team) kill(state, target, caster);
      else {
        interrupt(state, target);
        if (target.type === 'hero') {
          if (target.team !== hook.team) state.matchStats[hook.team].hookHits++;
          const before = target.hp;
          damage(state, caster, target, hook.damage);
          const lifesteal = getTalentBonus(caster, 'spellLifesteal');
          if (caster.alive && lifesteal && before > target.hp) restoreHealth(caster, (before - target.hp) * lifesteal);
        }
        if (target.alive) {
          hook.targetId = target.id;
          hook.targetTeleport = target.teleportSequence;
          target.modifiers.hookPull = { permanent: true, attackerId: caster.id, hookId: hook.id,
            duration: hook.distance / hook.speed, remaining: hook.distance / hook.speed };
        }
      }
      hook.returning = true;
    } else if (hook.distance >= hook.range - EPS) hook.returning = true;
    return true;
  }
  const unit = state.entities[hook.targetId];
  const rune = hook.runeId && state.runes.find((r) => r?.id === hook.runeId);
  hook.distance = Math.max(0, hook.distance - delta);
  hook.x = hook.originX + directionX * hook.distance;
  hook.y = hook.originY + directionY * hook.distance;
  const fraction = hook.latchDistance > EPS ? hook.distance / hook.latchDistance : 0;
  const x = hook.x + (hook.offsetX ?? 0) * fraction;
  const y = hook.y + (hook.offsetY ?? 0) * fraction;
  if (unit?.alive && !unit.modifiers.cyclone && unit.teleportSequence === hook.targetTeleport
    && unit.modifiers.hookPull?.hookId === hook.id) {
    displace(unit, x, y);
    unit.modifiers.hookPull.remaining = hook.distance / hook.speed;
    if (hook.distance <= EPS) delete unit.modifiers.hookPull;
  } else if (hook.targetId) {
    if (unit?.modifiers.hookPull?.hookId === hook.id) delete unit.modifiers.hookPull;
    delete hook.targetId;
  }
  if (rune) {
    rune.x = x;
    rune.y = y;
  }
  if (hook.distance > EPS) return true;
  caster.hookInFlight = false;
  queueSound(state, 'hook_return', hook);
  if (rune && caster.alive) {
    caster.mana = Math.min(caster.maxMana, caster.mana + hook.mana);
    pickupRune(state, caster, rune, true);
  }
  return false;
}

function updateDismember(state, hero, dt, magicDamage) {
  const target = state.entities[hero.channelTargetId];
  const cast = hero.casting;
  const debuff = target?.modifiers.dismembered;
  if (!target?.alive || target.modifiers.cyclone || debuff?.attackerId !== hero.id
    || !hero.alive || isDisabled(hero) || cast?.kind !== 'dismember') {
    endDismember(state, hero);
    return;
  }
  const dtUsed = Math.min(dt, cast.remaining);
  cast.remaining -= dtUsed;
  debuff.remaining = cast.remaining;
  const distance = distanceBetween(target, hero);
  const pull = Math.min(115 * dtUsed, Math.max(0, distance - (hero.radius + target.radius) * .8));
  if (pull > 0) displace(target, target.x + (hero.x - target.x) * pull / distance,
    target.y + (hero.y - target.y) * pull / distance);
  cast.elapsed += dtUsed;
  if (cast.elapsed + EPS >= PUDGE_SPELLS.dismember.tick || cast.remaining <= EPS) {
    const amount = magicDamage(state, hero, target, cast.dps * cast.elapsed);
    if (amount > 0 && hero.alive) restoreHealth(hero, amount);
    if (target.alive) queueVisual(state, 'dismember_hit', target, { endX: hero.x, endY: hero.y,
      unitId: target.id, casterId: hero.id });
    if (hero.alive && target.alive) {
      queueSound(state, 'dismember_tick', hero, false, { finished: cast.remaining <= EPS, targetId: target.id });
    }
    cast.elapsed = 0;
  }
  if (!target.alive || cast.remaining <= EPS) {
    endDismember(state, hero, !target.alive);
  }
}

export function updatePudgeCombat(state, dt, damage, magicDamage, kill) {
  for (let i = 0; i < state.hooks.length;) {
    if (advanceHook(state, state.hooks[i], dt, damage, kill)) i++;
    else state.hooks.splice(i, 1);
    if (state.matchResult) return;
  }
  for (const unit of state.units) if (unit.modifiers.rotSlow) delete unit.modifiers.rotSlow;
  for (const hero of [state.entities.radiantHero, state.entities.direHero]) {
    if (!isPudge(hero)) continue;
    const aura = hero.modifiers.rot;
    if (hero.alive && aura) {
      const rot = getPudgeAbilityStats(hero, 'W');
      aura.radius = rot.radius;
      aura.elapsed += dt;
      const ticks = Math.floor((aura.elapsed + EPS) / PUDGE_SPELLS.rot.tick);
      const amount = rot.dps * ticks * PUDGE_SPELLS.rot.tick;
      if (ticks) aura.elapsed -= ticks * PUDGE_SPELLS.rot.tick;
      for (const target of state.units) {
        if (!isEnemy(hero, target) || !['hero', 'creep', 'neutral'].includes(target.type)
          || target.modifiers.cyclone || distanceBetween(hero, target) > rot.radius) continue;
        target.modifiers.rotSlow = {
          permanent: true, slow: Math.max(target.modifiers.rotSlow?.slow ?? 0, rot.slow),
          healReduction: Math.max(target.modifiers.rotSlow?.healReduction ?? 0, rot.healReduction),
        };
        if (amount) magicDamage(state, hero, target, amount);
        if (state.matchResult) return;
      }
      if (amount) magicDamage(state, hero, hero, amount, 1);
    }
    if (hero.channelTargetId) updateDismember(state, hero, dt, magicDamage);
    if (state.matchResult) return;
  }
}
