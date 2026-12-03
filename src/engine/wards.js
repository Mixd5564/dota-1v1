import { isItemEnabled, ITEM_CAST_RANGE, scaledVision, WARD_VISION } from './config.js';
import { isWardPointWalkable } from './map.js';
import { breakInvisibility } from './modifiers.js';
import { queueSound } from './soundEvents.js';

export const WARD_ITEM = 'observer_ward';
export const SENTRY_ITEM = 'ward_sentry';
export const SENTRY_TRUE_SIGHT = scaledVision(1000);
export const SENTRY_VISION = scaledVision(150);
export const SENTRY_VISION_DURATION = 12;
export const WARD_LIFETIME = 180;
export const WARD_PLACEMENT_RANGE = ITEM_CAST_RANGE[WARD_ITEM];
const REFILL = 90;
const MAX_STOCK = 2;
const EPSILON = 1e-8;

export function getWardVisionRadius(ward, time) {
  if (ward.alive === false || ward.expiresAt <= time + EPSILON) return 0;
  return ward.sentry ? (ward.visionUntil > time + EPSILON ? SENTRY_VISION : 0) : WARD_VISION;
}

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
  for (let i = state.wards.length - 1; i >= 0; i--) {
    const ward = state.wards[i];
    if (ward.alive !== false && ward.expiresAt > state.matchTime + EPSILON) continue;
    ward.alive = false;
    delete state.entities[ward.id];
    state.wards.splice(i, 1);
  }
}

export const getWardPlacementRange = (id) => id === SENTRY_ITEM ? ITEM_CAST_RANGE[SENTRY_ITEM] : WARD_PLACEMENT_RANGE;

export function getWardItem(hero, slot) {
  const item = hero?.inventory[slot];
  return (item?.id === WARD_ITEM || item?.id === SENTRY_ITEM) && item.charges > 0 && isItemEnabled(item) ? item : null;
}

export function placeWard(state, hero, { slot, item, x, y }) {
  if (!hero.alive || !item || getWardItem(hero, slot) !== item || !isWardPointWalkable(x, y)
    || Math.hypot(hero.x - x, hero.y - y) > getWardPlacementRange(item.id) + EPSILON) return false;
  breakInvisibility(hero);
  const sentry = item.id === SENTRY_ITEM;
  const id = `ward-${state.wardSequence = (state.wardSequence ?? 0) + 1}`;
  const ward = { id, type: 'ward', sentry, alive: true, hp: 2, maxHp: 2, radius: 17,
    team: hero.team, x, y, expiresAt: state.matchTime + (sentry ? 420 : WARD_LIFETIME),
    visionUntil: sentry ? state.matchTime + SENTRY_VISION_DURATION : null };
  state.wards.push(ward);
  state.entities[id] = ward;
  queueSound(state, 'ward_place', { team: hero.team, x, y });
  item.fullSellTimer = 0;
  if (--item.charges === 0) hero.inventory[slot] = null;
  return true;
}
