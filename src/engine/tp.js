import { isWtfMode } from './config.js';
import { resolveCliffCollision } from './map.js';
import { breakInvisibility, getCooldown, getManaCost } from './modifiers.js';
import { clearPath, distanceBetween } from './movement.js';
import { queueSound, TP_CHANNEL_SOUND, TP_COMPLETE_SOUND } from './soundEvents.js';
import { setAttackTarget } from './targeting.js';
import { queueVisual } from './visualEvents.js';

export const TP_SCROLL = 'tp_scroll';
export const TP_COOLDOWN = 80;
export const TP_MANA = 75;
export const TP_DURATION = 3;
export const TP_DOUBLE_PRESS_MS = 350;
const LANDING_RADIUS = 140;
const EPSILON = 1e-8;

export function createTpSlot() {
  return { id: TP_SCROLL, charges: 1, cooldown: 0 };
}

export function getTpTargets(state, hero) {
  const fountain = state.entities[hero.team + 'Fountain'];
  return [fountain, ...state.map.structures.filter(({ faction, type }) => faction === hero.team && type !== 'fountain')
    .map(({ id }) => state.entities[id]).filter((unit) => unit?.alive)];
}

export function canCastTp(state, hero) {
  return Boolean(hero?.alive && !hero.modifiers.fear && !hero.modifiers.cyclone && !hero.modifiers.hookPull
    && !hero.modifiers.dismembered && !hero.modifiers.stun && !hero.tpChannel && hero.tpSlot.charges > 0
    && (isWtfMode(state, hero) || (hero.tpSlot.cooldown === 0 && hero.mana >= getManaCost(hero, TP_MANA))));
}

export function startTp(state, hero, x, y) {
  if (!canCastTp(state, hero) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const [fountain, ...structures] = getTpTargets(state, hero);
  const click = { x, y };
  let destination = { x: fountain.x, y: fountain.y };
  let target = fountain;
  for (const unit of structures) if (distanceBetween(unit, click) < distanceBetween(target, click)) target = unit;
  if (target !== fountain) {
    const direction = distanceBetween(target, click) > EPSILON ? click : fountain;
    const angle = Math.atan2(direction.y - target.y, direction.x - target.x);
    const landing = target.structure === 'T1' ? LANDING_RADIUS : 76;
    destination = resolveCliffCollision(target.x, target.y,
      target.x + Math.cos(angle) * landing, target.y + Math.sin(angle) * landing, hero.radius);
  }
  breakInvisibility(hero);
  if (!isWtfMode(state, hero)) {
    hero.mana -= getManaCost(hero, TP_MANA);
    hero.tpSlot.charges--;
    hero.tpSlot.cooldown = getCooldown(hero, TP_COOLDOWN);
  }
  hero.tpSlot.fullSellTimer = 0;
  hero.tpChannel = { destination, targetId: target.id, remaining: TP_DURATION };
  queueSound(state, TP_CHANNEL_SOUND, hero);
  queueSound(state, 'tp_start', hero);
  return true;
}

export function cancelTpOrder(hero) {
  hero.tpChannel = null;
}

export function finishTp(state, hero, completed = false) {
  const channel = hero.tpChannel;
  if (!channel) return;
  hero.tpChannel = null;
  if (!completed) return;
  hero.teleportSequence = (hero.teleportSequence ?? 0) + 1;
  hero.x = hero.targetX = channel.destination.x;
  hero.y = hero.targetY = channel.destination.y;
  clearPath(hero);
  setAttackTarget(hero);
  queueVisual(state, 'tp_arrive', hero);
  queueSound(state, TP_COMPLETE_SOUND, hero);
}

export function advanceTp(state, hero, dt) {
  if (!hero.tpChannel) return;
  if (!state.entities[hero.tpChannel.targetId]?.alive) {
    finishTp(state, hero);
    return;
  }
  hero.tpChannel.remaining -= dt;
  if (hero.tpChannel.remaining <= EPSILON) finishTp(state, hero, true);
}
