import { isWtfMode } from './config.js';
import { resolveCliffCollision } from './map.js';
import { clearPath, distanceBetween } from './movement.js';
import { queueSound, TP_CHANNEL_SOUND, TP_COMPLETE_SOUND } from './soundEvents.js';
import { setAttackTarget } from './targeting.js';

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
  const fountain = state.map.bases.find(({ faction }) => faction === hero.team);
  const tower = state.entities[`${hero.team}T1`];
  return tower.alive ? [fountain, tower] : [fountain];
}

export function canCastTp(state, hero) {
  return Boolean(hero?.alive && !hero.modifiers.fear && !hero.tpChannel && hero.tpSlot.charges > 0
    && (isWtfMode(state, hero) || (hero.tpSlot.cooldown === 0 && hero.mana >= TP_MANA)));
}

export function startTp(state, hero, x, y) {
  if (!canCastTp(state, hero) || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  const [fountain, tower] = getTpTargets(state, hero);
  const click = { x, y };
  let destination = { x: fountain.x, y: fountain.y };
  if (tower && distanceBetween(tower, click) < distanceBetween(fountain, click)) {
    const direction = distanceBetween(tower, click) ? click : fountain;
    const angle = Math.atan2(direction.y - tower.y, direction.x - tower.x);
    destination = resolveCliffCollision(tower.x, tower.y,
      tower.x + Math.cos(angle) * LANDING_RADIUS, tower.y + Math.sin(angle) * LANDING_RADIUS, hero.radius);
  }
  if (!isWtfMode(state, hero)) {
    hero.mana -= TP_MANA;
    hero.tpSlot.charges--;
    hero.tpSlot.cooldown = TP_COOLDOWN;
  }
  hero.tpSlot.fullSellTimer = 0;
  hero.tpChannel = { destination, remaining: TP_DURATION };
  queueSound(state, TP_CHANNEL_SOUND, hero);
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
  queueSound(state, TP_COMPLETE_SOUND, hero);
}

export function advanceTp(state, hero, dt) {
  if (!hero.tpChannel) return;
  hero.tpChannel.remaining -= dt;
  if (hero.tpChannel.remaining <= EPSILON) finishTp(state, hero, true);
}
