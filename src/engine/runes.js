import { HASTE_MOVE_SPEED, isItemEnabled, ITEM_EFFECT_DURATION } from './config.js';
import { distanceBetween } from './movement.js';
import { restoreHealth, restoreMana } from './modifiers.js';
import { queueSound } from './soundEvents.js';

export const RUNES = {
  water: { name: 'Вода', short: 'Вода', color: '#64eceb' },
  dd: { name: 'Двойной урон', short: 'DD', color: '#6d9fff', duration: 45, effect: { attackBonus: 1 } },
  haste: { name: 'Ускорение', short: 'Haste', color: '#ff636d', duration: 22, effect: { fixedMoveSpeed: HASTE_MOVE_SPEED } },
  regen: { name: 'Регенерация', short: 'Regen', color: '#78ed85', duration: 30,
    effect: { regeneration: { hpRate: 0.06, manaRate: 0.06 }, breakOnDamage: 'combat' } },
  arcane: { name: 'Волшебство', short: 'Arcane', color: '#d08bff', duration: 50,
    effect: { manaMultiplier: 0.7, cooldownMultiplier: 0.75 } },
  shield: { name: 'Щит', short: 'Shield', color: '#99dcff', duration: 75 },
  invis: { name: 'Невидимость', short: 'Invis', color: '#dbc3ff', duration: 45, fade: 2 },
};
export const POWER_TYPES = Object.keys(RUNES).filter((type) => type !== 'water');
export const BOTTLE_CAPACITY = 3;
const STORED_RUNE_DURATION = 90;
export const RUNE_INTERVAL = 120;
const FIRST_POWER_RUNE_AT = 360;
const RUNE_EPSILON = 1e-8;

function scheduledRuneType(time) {
  return time < FIRST_POWER_RUNE_AT ? 'water' : 'power';
}

export function getNextRuneInfo(matchTime) {
  const time = Math.max(1, Math.floor((matchTime + RUNE_EPSILON) / RUNE_INTERVAL) + 1) * RUNE_INTERVAL;
  return { type: scheduledRuneType(time), time, remaining: time - matchTime };
}

export function findBottle(hero) {
  return hero.inventory.find((item) => item?.id === 'bottle' && isItemEnabled(item));
}

export function findRuneAt(state, x, y) {
  return state.runes.find((rune) => rune && Math.hypot(rune.x - x, rune.y - y) <= 24);
}

export function activateStoredRune(state, hero, bottle) {
  if (!bottle.storedRune) return false;
  bottle.fullSellTimer = 0;
  applyPowerRune(hero, bottle.storedRune);
  state.itemEffects.push({ id: bottle.storedRune, unitId: hero.id, activation: true,
    x: hero.x, y: hero.y, team: hero.team, expiresAt: state.matchTime + ITEM_EFFECT_DURATION });
  bottle.storedRune = null;
  bottle.storedRuneTimer = 0;
  bottle.charges = BOTTLE_CAPACITY;
  queueSound(state, 'rune_pickup', hero);
  return true;
}

function applyPowerRune(hero, type) {
  const { duration, effect, fade = 0 } = RUNES[type];
  const modifier = { remaining: duration + fade, ...effect };
  if (type === 'shield') modifier.barrier = modifier.capacity = hero.maxHp * 0.5;
  hero.modifiers[type] = modifier;
}

function spawnRune(state, index, type, time) {
  state.runes[index] = { ...state.map.runeSpots[index], id: `rune-${time}-${index}-${type}`, type };
}

export function spawnWaterRunes(state, time = state.matchTime) {
  state.map.runeSpots.forEach((_, index) => spawnRune(state, index, 'water', time));
  return true;
}

export function spawnPowerRune(state, random, time = state.matchTime) {
  const spot = Math.floor(random() * state.map.runeSpots.length);
  const choices = POWER_TYPES.filter((type) => type !== state.lastPowerRune);
  const type = choices[Math.floor(random() * choices.length)];
  state.runes.fill(null);
  spawnRune(state, spot, type, time);
  state.lastPowerRune = type;
  return true;
}

export function updateRunes(state, random) {
  while (state.matchTime + RUNE_EPSILON >= state.nextRuneAt) {
    const time = state.nextRuneAt;
    if (scheduledRuneType(time) === 'water') {
      spawnWaterRunes(state, time);
    } else {
      spawnPowerRune(state, random, time);
    }
    state.nextRuneAt += RUNE_INTERVAL;
  }
}

export function pickupRune(state, hero, rune, hooked = false) {
  const index = state.runes.indexOf(rune);
  if (!hero.alive || index < 0 || !rune ||
    (!hooked && distanceBetween(hero, rune) > (hero.runeTargetId === rune.id ? 70 : 48) + 1e-8)) return false;

  const bottle = findBottle(hero);
  if (rune.type === 'water') {
    if (bottle) bottle.charges = Math.max(2, bottle.charges);
    restoreHealth(hero, 40);
    restoreMana(hero, 80);
  } else if (bottle) {
    if (bottle.storedRune) activateStoredRune(state, hero, bottle);
    bottle.charges = BOTTLE_CAPACITY;
    bottle.storedRune = rune.type;
    bottle.storedRuneTimer = STORED_RUNE_DURATION;
  } else {
    applyPowerRune(hero, rune.type);
  }
  state.itemEffects.push({ id: rune.type, team: hero.team, x: rune.x, y: rune.y,
    expiresAt: state.matchTime + ITEM_EFFECT_DURATION });
  state.runes[index] = null;
  state.matchStats[hero.team].runesPicked++;
  queueSound(state, 'rune_pickup', { team: hero.team, x: rune.x, y: rune.y }, false, bottle ? { variant: 'bottle' } : undefined);
  return true;
}
