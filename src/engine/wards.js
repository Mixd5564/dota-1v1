import { isItemEnabled } from './config.js';
import { isWardPointWalkable } from './map.js';
import { queueSound } from './soundEvents.js';

export const WARD_ITEM = 'observer_ward';
export const WARD_LIFETIME = 180;
export const WARD_PLACEMENT_RANGE = 260;
const REFILL = 90;
const MAX_STOCK = 2;
const EPSILON = 1e-8;

export function createWardShop(time = 0) {
  return Object.fromEntries(['radiant', 'dire'].map((team) => [team, { stock: 1, nextAt: time + REFILL }]));
}

export function takeWardStock(state, team) {
  const shop = state.wardShop[team];
  if (!shop.stock) return false;
  shop.stock--;
  shop.nextAt ??= state.matchTime + REFILL;
  return true;
}

export function updateWards(state) {
  for (const team of ['radiant', 'dire']) {
    const shop = state.wardShop[team];
    while (shop.nextAt !== null && shop.nextAt <= state.matchTime + EPSILON) {
      shop.stock++;
      shop.nextAt = shop.stock === MAX_STOCK ? null : shop.nextAt + REFILL;
    }
  }
  while (state.wards[0]?.expiresAt <= state.matchTime + EPSILON) state.wards.shift();
}

export function getWardItem(hero, slot) {
  const item = hero?.inventory[slot];
  return item?.id === WARD_ITEM && item.charges > 0 && isItemEnabled(item) ? item : null;
}

export function placeWard(state, hero, { slot, item, x, y }) {
  if (!hero.alive || !item || getWardItem(hero, slot) !== item || !isWardPointWalkable(x, y)
    || Math.hypot(hero.x - x, hero.y - y) > WARD_PLACEMENT_RANGE + EPSILON) return false;
  state.wards.push({ type: 'ward', team: hero.team, x, y, expiresAt: state.matchTime + WARD_LIFETIME });
  queueSound(state, 'ward_place', { team: hero.team, x, y });
  if (--item.charges === 0) hero.inventory[slot] = null;
  return true;
}
