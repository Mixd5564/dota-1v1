import { soulDamage } from './abilities.js';
import { isItemEnabled } from './config.js';
import { getAttackDamage, physicalDamage } from './modifiers.js';
import { isStructure, isStructureInvulnerable } from './structures.js';
import { canDeny, isEnemy } from './targeting.js';
import { isEntityVisible } from './vision.js';

const APPROACH = 75;
export const JOYSTICK_LEASE = .35;
export const JOYSTICK_DEADZONE = .08;

export function joystickIntent(hero, dx, dy, deadzone = JOYSTICK_DEADZONE) {
  const magnitude = Math.hypot(dx, dy);
  if (!Number.isFinite(magnitude) || magnitude <= deadzone || magnitude === 0) return null;
  const x = dx / magnitude, y = dy / magnitude;
  return {
    x: hero.x + 240 * x, y: hero.y + 240 * y, angle: Math.atan2(y, x),
    dx: x, dy: y, strength: Math.min(1, (magnitude - deadzone) / (1 - deadzone)),
  };
}

function heroFor(state, team) {
  const hero = state.entities[team + 'Hero'];
  return hero?.alive ? hero : null;
}

function attackable(state, hero, target) {
  return !target.fortified && !isStructureInvulnerable(state, target)
    && isEntityVisible(state, hero.team, target);
}

export function pickSmartAttackTarget(state, team) {
  const hero = heroFor(state, team);
  if (!hero) return null;
  let best = null, priority = Infinity, distance = Infinity;
  for (const target of [...state.units, ...state.wards]) {
    if (!isEnemy(hero, target) || !attackable(state, hero, target)) continue;
    const rank = target.type === 'hero' ? 0 : (target.type === 'creep' || target.type === 'neutral') ? 1 :
      isStructure(target) ? 2 : target.type === 'ward' ? 3 : Infinity;
    const range = Math.hypot(target.x - hero.x, target.y - hero.y);
    if (range > hero.attackRange + (rank === 0 ? 230 : 190) || rank === Infinity) continue;
    if (rank < priority || (rank === priority && range < distance)) {
      best = target;
      priority = rank;
      distance = range;
    }
  }
  return best;
}

export function pickLastHitTarget(state, team) {
  const hero = heroFor(state, team);
  if (!hero) return null;
  const blade = hero.inventory.some((item) => item?.id === 'quelling_blade' && isItemEnabled(item));
  const damage = getAttackDamage(hero) + soulDamage(hero) + (blade ? (hero.projectileSpeed ? 4 : 8) : 0);
  let best = null, lethal = false;
  for (const target of state.units) {
    if ((target.type !== 'creep' && target.type !== 'neutral') || !isEnemy(hero, target) || !attackable(state, hero, target)
      || Math.hypot(target.x - hero.x, target.y - hero.y) > hero.attackRange + APPROACH) continue;
    const kill = target.hp <= physicalDamage(state, target, damage);
    if (!best || (kill && !lethal) || (kill === lethal && target.hp < best.hp)) {
      best = target;
      lethal = kill;
    }
  }
  return best;
}

export function pickDenyTarget(state, team) {
  const hero = heroFor(state, team);
  if (!hero) return null;
  let best = null;
  for (const target of state.units) {
    if (canDeny(hero, target, true) && attackable(state, hero, target)
      && Math.hypot(target.x - hero.x, target.y - hero.y) <= hero.attackRange + APPROACH
      && (!best || target.hp < best.hp)) best = target;
  }
  return best;
}
