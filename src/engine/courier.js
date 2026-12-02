import { createUnit } from './entities.js';
import { deliverCargo } from './items.js';
import { getMoveSpeed, toWorldSpeed } from './modifiers.js';
import { distanceBetween } from './movement.js';
import { COURIER_DELIVER_SOUND, queueSound } from './soundEvents.js';
import { queueVisual } from './visualEvents.js';

export const COURIER_RESPAWN_TIME = 60;
export const COURIER_BOUNTY = 50;
const DELIVERY_RANGE = 90;
const EPSILON = 1e-8;
export const COURIER_BOOST_DURATION = 3;
export const COURIER_BOOST_COOLDOWN = 45;

export function isCourierFlying(courier) {
  return courier.status === 'delivering' || courier.status === 'returning';
}

export function canBoostCourier(state, courier) {
  return Boolean(courier?.alive && isCourierFlying(courier) && state.matchTime >= (courier.boostReadyAt ?? -Infinity));
}

export function boostCourier(state, courier) {
  if (!canBoostCourier(state, courier)) return false;
  courier.boostUntil = state.matchTime + COURIER_BOOST_DURATION;
  courier.boostReadyAt = state.matchTime + COURIER_BOOST_COOLDOWN;
  return true;
}

export function createCourier(base) {
  const team = base.faction;
  return {
    ...createUnit(`${team}Courier`, 'courier', team, base, { maxHp: 100, armor: 0, moveSpeed: 380, radius: 18 }),
    base, status: 'idle_base', cargo: [], fetchAtBase: false,
  };
}

function depart(state, courier, hero) {
  for (let slot = 0; slot < hero.stash.length; slot++) {
    if (hero.stash[slot]) courier.cargo.push(hero.stash[slot]);
    hero.stash[slot] = null;
  }
  if (!courier.cargo.length) return false;
  courier.status = 'delivering';
  courier.flightStartedAt = state.matchTime;
  queueSound(state, COURIER_DELIVER_SOUND, courier);
  return true;
}

export function commandCourierDeliver(state, team) {
  if (team !== 'radiant' && team !== 'dire') return false;
  const courier = state.couriers[team];
  const hero = state.entities[`${team}Hero`];
  if (!courier.alive || !hero.alive) return false;
  if (courier.status === 'idle_base') return depart(state, courier, hero);
  if (courier.status === 'delivering' && courier.cargo.length) return false;
  if (!courier.cargo.length && !hero.stash.some(Boolean)) return false;
  courier.status = 'returning';
  courier.fetchAtBase = true;
  return true;
}

function flyTo(state, courier, target, dt) {
  const distance = distanceBetween(courier, target);
  if (distance > EPSILON) courier.angle = Math.atan2(target.y - courier.y, target.x - courier.x);
  const boost = (courier.boostUntil ?? -Infinity) > state.matchTime ? 1.65 : 1;
  const step = toWorldSpeed(getMoveSpeed(courier)) * dt * boost;
  if (distance <= step + EPSILON) {
    courier.x = target.x;
    courier.y = target.y;
    return true;
  }
  courier.x += (target.x - courier.x) / distance * step;
  courier.y += (target.y - courier.y) / distance * step;
  return false;
}

export function updateCouriers(state, dt) {
  for (const courier of Object.values(state.couriers)) {
    if (courier.team === 'dire' && state.sandbox.botFrozen) continue;
    const hero = state.entities[`${courier.team}Hero`];
    if (!courier.alive) {
      courier.respawnTimer = Math.max(0, courier.respawnTimer - dt);
      if (courier.respawnTimer > EPSILON) continue;
      courier.respawnTimer = 0;
      courier.alive = true;
      courier.hp = courier.maxHp;
      courier.x = courier.base.x;
      courier.y = courier.base.y;
      courier.status = 'idle_base';
    }
    if (courier.status === 'delivering') {
      if (!hero.alive) {
        courier.status = 'returning';
      } else {
        if (distanceBetween(courier, hero) > DELIVERY_RANGE) flyTo(state, courier, hero, dt);
        if (distanceBetween(courier, hero) <= DELIVERY_RANGE) {
          const count = courier.cargo.length;
          courier.cargo = deliverCargo(hero, courier.cargo, state);
          if (courier.cargo.length < count) queueVisual(state, 'courier_delivery', hero, { unitId: hero.id });
          courier.status = 'returning';
        }
      }
    } else if (courier.status === 'returning' && flyTo(state, courier, courier.base, dt)) {
      courier.status = 'idle_base';
      if (courier.fetchAtBase && hero.alive) depart(state, courier, hero);
      courier.fetchAtBase = false;
    }
  }
}
