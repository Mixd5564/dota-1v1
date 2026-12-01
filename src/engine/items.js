import { ATTRIBUTE_STATS, BACKPACK_ACTIVATION_DELAY, BACKPACK_COOLDOWN_RATE,
  BLINK_COOLDOWN, BLINK_DAMAGE_LOCK, BLINK_RANGE, HEALING_SALVE, isItemEnabled, isWtfMode,
  ITEM_EFFECT_DURATION, TANGO } from './config.js';
import { map } from './map.js';
import { distanceBetween } from './movement.js';
import { activateStoredRune, BOTTLE_CAPACITY } from './runes.js';
import { queueSound } from './soundEvents.js';
import { isEntityVisible } from './vision.js';
import { takeWardStock, WARD_ITEM } from './wards.js';
import { TP_COOLDOWN, TP_DURATION, TP_MANA, TP_SCROLL } from './tp.js';
import { BRANCH_RANGE, cutTree, PLANTED_LIFETIME, plantTree, TANGO_RANGE } from './trees.js';
import { syncAttackCooldown } from './attributes.js';

export const ITEMS = {
  [TP_SCROLL]: { name: 'Town Portal Scroll', cost: 100, charges: 1,
    description: `Фонтан или союзная Т1. Подготовка ${TP_DURATION} с, ${TP_MANA} маны, КД ${TP_COOLDOWN} с.` },
  iron_branch: { name: 'Iron Branch', short: 'BR', cost: 50, attributes: { all: 1 }, treeRange: BRANCH_RANGE,
    description: `Сажает Счастливое деревце на ${PLANTED_LIFETIME} с. Дальность ${BRANCH_RANGE}. Двойное нажатие сажает перед героем.` },
  tango: { name: 'Tango', short: 'TG', cost: 90, charges: TANGO.charges, stackable: true,
    treeRange: TANGO_RANGE,
    description: `${TANGO.charges} заряда. Съедает дерево. +${TANGO.hpRegen} HP/с на ${TANGO.duration} с или на ${TANGO.plantedDuration} с от дерева Iron Branch. Регенерация и время не складываются. При повторном применении сохраняется большее время. Урон не прерывает эффект.`,
    buff: { remaining: TANGO.duration, regeneration: { hpRegen: TANGO.hpRegen } } },
  faerie_fire: { name: 'Faerie Fire', short: 'FF', cost: 65, charges: 1,
    description: '+2 урона. Восстанавливает 85 HP при использовании.',
    stats: { attackDamage: 2 }, heal: 85 },
  salve: { name: 'Healing Salve', short: 'HS', cost: 100, charges: 1, stackable: true,
    description: `+${HEALING_SALVE.hpRegen} HP/с на ${HEALING_SALVE.duration} с. Повторное применение обновляет таймер. Регенерация и время не складываются. Урон вражеского героя или башни T1 прерывает эффект. Урон линейных крипов не прерывает лечение.`,
    buff: { remaining: HEALING_SALVE.duration, regeneration: { hpRegen: HEALING_SALVE.hpRegen }, breakOnDamage: true } },
  bottle: { name: 'Bottle', short: 'BT', cost: 675, charges: BOTTLE_CAPACITY,
    description: 'Хранит руну силы. Заряд даёт +40 HP/с и +22 MP/с на 2.7 с. Урон вражеского героя или вышки прерывает восстановление.',
    buff: { remaining: 2.7, regeneration: { hpRegen: 40, manaRegen: 22 }, breakOnDamage: true } },
  boots: { name: 'Boots of Speed', short: 'BS', cost: 500,
    description: '+45 к скорости передвижения. Бонус нескольких пар не складывается.',
    stats: { moveSpeed: 45 } },
  wraith_band: { name: 'Wraith Band', short: 'WB', cost: 505,
    description: '+1.5 брони дополнительно.',
    attributes: { str: 2, agi: 5, int: 2 }, stats: { armor: 1.5 } },
  [WARD_ITEM]: { name: 'Observer Ward', cost: 0, charges: 1,
    description: 'Открывает область радиусом 680 на 3 минуты. Дальность установки 260.' },
  magic_stick: { name: 'Magic Stick', cost: 200, charges: 0, maxCharges: 10, cooldown: 13,
    description: 'До 10 зарядов от видимых вражеских кастов в радиусе 660. Восстанавливает 15 HP и маны за заряд. КД 13 с.' },
  magic_wand: { name: 'Magic Wand', cost: 450, charges: 0, maxCharges: 20, cooldown: 13,
    attributes: { all: 3 },
    description: 'До 20 зарядов, по 15 HP и маны за заряд. КД 13 с.' },
  power_treads: { name: 'Power Treads', cost: 1400, stats: { moveSpeed: 45, attackSpeed: 25 }, attributes: { str: 10, agi: 10, int: 10 }, treadAttr: 'str',
    description: '+45 к скорости, −15% к интервалу атаки. Сила → Интеллект → Ловкость. Переключение сохраняет долю HP и маны.' },
  infused_raindrops: { name: 'Infused Raindrops', cost: 225, charges: 6, cooldown: 7, stats: { manaRegen: 0.8 },
    description: '+0.8 маны/с. Блокирует до 120 магического урона от попадания ≥75. 6 зарядов, КД 7 с.' },
  blink_dagger: { name: 'Blink Dagger', cost: 2250, cooldown: BLINK_COOLDOWN,
    description: `Прыжок до ${BLINK_RANGE} px. При клике дальше герой прыгает на 530 px. КД ${BLINK_COOLDOWN} с. Урон вражеского героя блокирует прыжок на ${BLINK_DAMAGE_LOCK} с.` },
};

const NEXT_TREAD = { str: 'int', int: 'agi', agi: 'str' };

export function getAttributeBonuses(attributes = {}) {
  const bonuses = {};
  for (const [attribute, conversions] of Object.entries(ATTRIBUTE_STATS)) {
    const points = (attributes.all ?? 0) + (attributes[attribute] ?? 0);
    if (!points) continue;
    for (const [stat, perPoint] of Object.entries(conversions)) bonuses[stat] = points * perPoint;
  }
  return bonuses;
}

export function getItemValue(item) {
  const spec = ITEMS[item.id];
  return spec.stackable || item.id === TP_SCROLL ? spec.cost / spec.charges * item.charges : spec.cost;
}

export function getSellPrice(item) {
  return (typeof item === 'string' ? ITEMS[item].cost : getItemValue(item)) * 0.5;
}

const STASH_REFUND_TIME = 10;
export const UPGRADE_COMPONENTS = {
  power_treads: ['boots'],
  magic_wand: ['magic_stick', 'iron_branch', 'iron_branch'],
};

export function isInBaseShop(hero) {
  const fountain = map.bases.find(({ faction }) => faction === hero.team);
  return distanceBetween(hero, fountain) <= map.fountainRadius;
}

function pendingItems(hero, state) {
  return [...hero.stash, ...(state?.couriers?.[hero.team]?.cargo ?? [])];
}

function carriedItems(hero) {
  return [hero.inventory, hero.backpack];
}

export function isItemReserved(hero, item, state) {
  return pendingItems(hero, state).some((order) => order?.components?.includes(item));
}

export function getAvailableItems(hero, state) {
  const pending = pendingItems(hero, state);
  const reserved = new Set(pending.flatMap((item) => item?.components ?? []));
  return [...hero.inventory, ...hero.backpack, ...pending].filter((item) => item && !reserved.has(item));
}

function canStack(item, itemId) {
  return item?.id === itemId && (ITEMS[itemId].stackable || itemId === WARD_ITEM || itemId === TP_SCROLL);
}

function findDestination(storages, itemId, components) {
  for (const storage of storages) {
    const slot = storage.findIndex((item) => canStack(item, itemId));
    if (slot >= 0) return { storage, slot };
  }
  for (const storage of storages) {
    const componentSlot = components.map((part) => storage.indexOf(part)).find((slot) => slot >= 0);
    const slot = componentSlot ?? storage.indexOf(null);
    if (slot >= 0) return { storage, slot };
  }
  return null;
}

function purchasePlan(hero, itemId, state) {
  const remote = (state?.mode === 'duel' || state?.mode === 'multiplayer') && !isInBaseShop(hero);
  const pending = pendingItems(hero, state);
  const components = [];
  const recipe = UPGRADE_COMPONENTS[itemId];
  if (recipe) {
    const available = getAvailableItems(hero, state);
    for (const id of recipe) {
      const index = available.findIndex((item) => item.id === id);
      if (index >= 0) components.push(...available.splice(index, 1));
      else if (!components.length) break;
    }
  }
  const credit = components.reduce((sum, item) => sum + ITEMS[item.id].cost, 0);
  const destination = findDestination(remote ? [hero.stash] : carriedItems(hero), itemId, components);
  return { remote, components, price: ITEMS[itemId].cost - credit, destination, pending };
}

export function getItemPrice(hero, itemId, state) {
  return purchasePlan(hero, itemId, state).price;
}

export function canBuyItem(hero, itemId, state) {
  if (!hero || !Object.hasOwn(ITEMS, itemId)) return false;
  const { price, destination, remote, pending } = purchasePlan(hero, itemId, state);
  return hero.gold >= price && (Boolean(destination) || (!remote && itemId === TP_SCROLL))
    && (itemId !== WARD_ITEM || state?.wardShop[hero.team].stock > 0)
    && (itemId !== 'bottle' || ![...hero.inventory, ...hero.backpack, ...pending].some((item) => item?.id === 'bottle'));
}

function inventoryStats(inventory) {
  const bonuses = {};
  const points = { str: 0, agi: 0, int: 0 };
  for (const item of inventory) {
    if (!isItemEnabled(item)) continue;
    const { stats, attributes } = ITEMS[item.id];
    const active = item.treadAttr ? { [item.treadAttr]: attributes[item.treadAttr] } : attributes;
    for (const key of Object.keys(points)) points[key] += (active?.[key] ?? 0) + (active?.all ?? 0);
    for (const [key, value] of Object.entries(stats ?? {})) {
      bonuses[key] = key === 'moveSpeed' ? Math.max(bonuses[key] ?? 0, value) : (bonuses[key] ?? 0) + value;
    }
  }
  for (const [key, value] of Object.entries(getAttributeBonuses(points))) {
    if (key !== 'attackSpeed') bonuses[key] = (bonuses[key] ?? 0) + value;
  }
  return { bonuses, points };
}

function changeInventory(hero, change, keepRatio = false) {
  const before = inventoryStats(hero.inventory);
  const { maxHp, maxMana } = hero;
  change();
  const after = inventoryStats(hero.inventory);
  for (const key of new Set([...Object.keys(before.bonuses), ...Object.keys(after.bonuses)])) {
    const delta = (after.bonuses[key] ?? 0) - (before.bonuses[key] ?? 0);
    if (delta) hero[key === 'attackSpeed' ? 'attackSpeedBonus' : key] += delta;
  }
  hero.bonusAttributes = after.points;
  syncAttackCooldown(hero);
  if (hero.alive && hero.maxHp !== maxHp) {
    hero.hp = keepRatio ? hero.hp * hero.maxHp / maxHp : Math.max(1, Math.min(hero.maxHp, hero.hp + hero.maxHp - maxHp));
  }
  if (hero.maxMana !== maxMana) {
    hero.mana = keepRatio ? hero.mana * hero.maxMana / maxMana : Math.max(0, Math.min(hero.maxMana, hero.mana + hero.maxMana - maxMana));
  }
}

function replaceItem(hero, index, next) {
  changeInventory(hero, () => { hero.inventory[index] = next; });
}

export function buyItem(hero, itemId, state) {
  if (!canBuyItem(hero, itemId, state)) return false;
  if (itemId === WARD_ITEM && !takeWardStock(state, hero.team)) return false;
  const { remote, components, price, destination } = purchasePlan(hero, itemId, state);
  const { charges = null, treadAttr } = ITEMS[itemId];
  hero.gold -= price;
  const stack = !remote && itemId === TP_SCROLL ? hero.tpSlot : destination.storage[destination.slot];
  if (canStack(stack, itemId)) {
    const incoming = { charges, refundUntil: remote ? state.matchTime + STASH_REFUND_TIME : undefined };
    mergeCharges(stack, incoming, remote ? state.matchTime : undefined);
    return true;
  }
  const component = itemId === 'magic_wand' ? components[0] : null;
  const item = { id: itemId, charges: component?.charges ?? charges, cooldown: component?.cooldown ?? 0,
    storedRune: null, storedRuneTimer: 0 };
  if (treadAttr) item.treadAttr = treadAttr;
  const held = components.filter((part) => carriedItems(hero).some((storage) => storage.includes(part)));
  for (const part of components) {
    const slot = hero.stash.indexOf(part);
    if (slot >= 0) hero.stash[slot] = null;
  }
  const courier = state?.couriers?.[hero.team];
  if (courier && components.some((part) => courier.cargo.includes(part))) {
    courier.cargo = courier.cargo.filter((part) => !components.includes(part));
  }
  if (remote) {
    item.components = held;
    item.refundUntil = state.matchTime + STASH_REFUND_TIME;
    destination.storage[destination.slot] = item;
  } else {
    equipItem(hero, item, destination, held);
  }
  return true;
}

function settleOrder(hero, item, components) {
  const stick = components.find((part) => part.id === 'magic_stick');
  if (stick) {
    item.charges = stick.charges;
    item.cooldown = stick.cooldown;
  }
  for (const part of components) {
    const storage = carriedItems(hero).find((slots) => slots.includes(part));
    if (storage) storage[storage.indexOf(part)] = null;
  }
  delete item.components;
  delete item.refundUntil;
  delete item.refunds;
}

function equipItem(hero, item, { storage, slot }, components) {
  changeInventory(hero, () => {
    settleOrder(hero, item, components);
    storage[slot] = item;
  });
}

function mergeCharges(target, source, matchTime) {
  if (matchTime !== undefined && ITEMS[target.id].stackable) {
    // Keep each purchase's original refund deadline when charges share a stash slot.
    const refunds = (item) => item.refunds ?? [{ charges: item.charges, refundUntil: item.refundUntil }];
    target.refunds = [...refunds(target), ...refunds(source)].filter((lot) => lot.refundUntil >= matchTime);
    delete target.refundUntil;
  } else if (source.refundUntil !== undefined && matchTime !== undefined) {
    target.refundUntil = source.refundUntil;
  }
  target.charges += source.charges;
}

export function deliverItem(hero, item) {
  if (item.id === TP_SCROLL) {
    hero.tpSlot.charges += item.charges;
    return true;
  }
  const components = item.components ?? [];
  const destination = findDestination(carriedItems(hero), item.id, components);
  if (!destination) return false;
  const { storage, slot } = destination;
  if (canStack(storage[slot], item.id)) mergeCharges(storage[slot], item);
  else equipItem(hero, item, destination, components);
  return true;
}

export function getStashSellPrice(item, matchTime) {
  const heldCredit = (item.components ?? []).reduce((sum, part) => sum + ITEMS[part.id].cost, 0);
  const value = getItemValue(item) - heldCredit;
  if (item.refunds) {
    const refundable = item.refunds.reduce((sum, lot) => sum + (matchTime <= lot.refundUntil ? lot.charges : 0), 0);
    return (value + refundable * ITEMS[item.id].cost / ITEMS[item.id].charges) * 0.5;
  }
  return matchTime <= item.refundUntil ? value : value * 0.5;
}

const ITEM_STORAGES = ['inventory', 'backpack', 'stash'];

export function sellItem(hero, slotIndex, state, location = 'inventory') {
  if (typeof location === 'boolean') location = location ? 'stash' : 'inventory';
  if (!ITEM_STORAGES.includes(location)) return false;
  const storage = hero?.[location];
  const item = Number.isInteger(slotIndex) && storage?.[slotIndex];
  if (!item || isItemReserved(hero, item, state)) return false;
  if (location === 'stash') {
    hero.gold += getStashSellPrice(item, state.matchTime);
    storage[slotIndex] = null;
    return true;
  }
  hero.gold += getSellPrice(item);
  if (location === 'inventory') replaceItem(hero, slotIndex, null);
  else storage[slotIndex] = null;
  return true;
}

export function moveItem(state, hero, from, to) {
  if (!hero?.alive || ![from, to].every((ref) => ITEM_STORAGES.includes(ref?.storage)
    && Number.isInteger(ref.slot) && ref.slot >= 0 && ref.slot < hero[ref.storage].length)) return false;
  if (from.storage === to.storage && from.slot === to.slot) return false;
  const fromStash = from.storage === 'stash', toStash = to.storage === 'stash';
  const atBase = isInBaseShop(hero);
  if ((fromStash || toStash) && !atBase) return false;
  const source = hero[from.storage], destination = hero[to.storage];
  const item = source[from.slot], target = destination[to.slot];
  if (!item) return false;
  if (fromStash && !toStash && item.id === TP_SCROLL) {
    hero.tpSlot.charges += item.charges;
    source[from.slot] = null;
    return true;
  }
  const stacking = canStack(target, item.id);
  const completing = !stacking && fromStash !== toStash ? (fromStash ? item : target) : null;
  const leaving = fromStash !== toStash ? (fromStash ? target : item) : null;
  const components = completing?.components ?? [];
  if (leaving && !components.includes(leaving) && isItemReserved(hero, leaving, state)) return false;
  const activation = (entry, origin, end) => {
    if (!entry || origin === end) return;
    if (origin === 'backpack' && end === 'inventory') entry.backpackCooldown = atBase ? 0 : BACKPACK_ACTIVATION_DELAY;
    else if (end !== 'inventory') delete entry.backpackCooldown;
  };
  changeInventory(hero, () => {
    if (completing) settleOrder(hero, completing, components);
    if (stacking) {
      mergeCharges(target, item, toStash ? state.matchTime : undefined);
      if (to.storage === 'inventory') {
        const delay = from.storage === 'backpack' && !atBase ? BACKPACK_ACTIVATION_DELAY : item.backpackCooldown ?? 0;
        if (from.storage === 'backpack' && atBase) target.backpackCooldown = 0;
        else if (delay > (target.backpackCooldown ?? 0)) target.backpackCooldown = delay;
      }
      source[from.slot] = null;
    } else {
      const movingTp = completing?.id === TP_SCROLL;
      if (movingTp) hero.tpSlot.charges += completing.charges;
      const swap = movingTp || components.includes(target) ? null : target;
      activation(item, from.storage, to.storage);
      activation(swap, to.storage, from.storage);
      source[from.slot] = swap;
      destination[to.slot] = components.includes(item) ? null : item;
    }
  });
  return true;
}

export function useItem(state, hero, slotIndex) {
  if (!hero?.alive || hero.modifiers.fear || !Number.isInteger(slotIndex)) return false;
  const item = hero.inventory[slotIndex];
  const wtf = isWtfMode(state, hero);
  if (!isItemEnabled(item) || (hero.tpChannel && item.id !== 'power_treads') || (!wtf && item.cooldown > 0)) return false;
  if (item.id === WARD_ITEM) return item.charges > 0 ? 'wardPlacement' : false;
  if (item.id === 'blink_dagger') return 'blinkPlacement';
  if (getTreeItem(state, hero, slotIndex)) return item.id === 'tango' ? 'treeTarget' : 'treePlacement';
  if (item.id === 'power_treads') {
    changeInventory(hero, () => { item.treadAttr = NEXT_TREAD[item.treadAttr]; }, true);
    queueSound(state, 'treads_toggle', hero);
    return true;
  }
  if (item.id === 'infused_raindrops') return false;
  if (item.id === 'bottle' && activateStoredRune(state, hero, item)) return true;
  if (!item.charges) return false;

  const { buff, heal, maxCharges, cooldown } = ITEMS[item.id];
  if (maxCharges) {
    const amount = item.charges * 15;
    hero.hp = Math.min(hero.maxHp, hero.hp + amount);
    hero.mana = Math.min(hero.maxMana, hero.mana + amount);
    item.charges = 0;
    item.cooldown = wtf ? 0 : cooldown;
    addItemEffect(state, 'stick_use', hero);
    return true;
  }
  if (heal) hero.hp = Math.min(hero.maxHp, hero.hp + heal);
  if (buff) hero.modifiers[item.id] = { ...buff };
  if (buff || heal) addItemEffect(state, 'heal', hero, false);
  if (buff || heal) queueSound(state, item.id === 'bottle' ? 'bottle' : 'consume', hero);
  item.charges--;
  if (item.charges <= 0 && item.id !== 'bottle') replaceItem(hero, slotIndex, null);
  return true;
}

export function getTreeItem(state, hero, slot) {
  const item = Number.isInteger(slot) && hero?.inventory[slot];
  if (!isItemEnabled(item)) return null;
  if (item?.id === 'tango' && item.charges > 0) return item;
  if (item?.id === 'iron_branch' && !isItemReserved(hero, item, state)) return item;
  return null;
}

export function castTreeItem(state, hero, { slot, item, target }) {
  if (!hero.alive || getTreeItem(state, hero, slot) !== item
    || distanceBetween(hero, target) > ITEMS[item.id].treeRange + 1e-7) return false;
  if (item.id === 'iron_branch') {
    if (!plantTree(state, target.x, target.y)) return false;
    replaceItem(hero, slot, null);
    return true;
  }
  if (!cutTree(target)) return false;
  const duration = target.isPlanted ? TANGO.plantedDuration : TANGO.duration;
  const current = hero.modifiers.tango;
  if (!current || duration > current.remaining) {
    hero.modifiers.tango = { ...ITEMS.tango.buff, remaining: duration, duration };
  }
  if (--item.charges <= 0) replaceItem(hero, slot, null);
  addItemEffect(state, 'tree_cut', { x: target.x, y: target.y, team: hero.team, biome: target.biome });
  return true;
}

export function addItemEffect(state, id, source, playSound = true, departure = false) {
  state.itemEffects.push({ id, departure, x: source.x, y: source.y, team: source.team,
    ...(source.biome && { biome: source.biome }),
    expiresAt: state.matchTime + ITEM_EFFECT_DURATION });
  if (playSound) queueSound(state, id, source);
}

export function getEnergyItem(hero) {
  return hero.inventory.find((item) => item?.id === 'magic_wand' && isItemEnabled(item))
    ?? hero.inventory.find((item) => item?.id === 'magic_stick' && isItemEnabled(item));
}

export const ENERGY_CHARGE_RANGE = 660;

export function chargeEnergyItem(state, caster) {
  const rival = state.entities[caster.team === 'radiant' ? 'direHero' : 'radiantHero'];
  if (!rival.alive || Math.hypot(rival.x - caster.x, rival.y - caster.y) > ENERGY_CHARGE_RANGE + 1e-8) return;
  const item = getEnergyItem(rival);
  if (item && isEntityVisible(state, rival.team, caster)) item.charges = Math.min(ITEMS[item.id].maxCharges, item.charges + 1);
}

export function blockMagicDamage(state, target, incoming, damage) {
  if (target.type !== 'hero' || incoming < 75 || damage <= 0) return damage;
  const slot = target.inventory.findIndex((item) => item?.id === 'infused_raindrops' && isItemEnabled(item)
    && item.charges > 0 && !item.cooldown);
  if (slot < 0) return damage;
  const item = target.inventory[slot];
  item.cooldown = isWtfMode(state, target) ? 0 : ITEMS[item.id].cooldown;
  if (--item.charges === 0) replaceItem(target, slot, null);
  addItemEffect(state, 'raindrop_block', target);
  return Math.max(0, damage - 120);
}

export function delayBlinkOnDamage(state, target, attacker, damage) {
  if (target.type !== 'hero' || attacker?.type !== 'hero' || target.team === attacker.team || damage <= 0) return;
  if (isWtfMode(state, target)) return;
  for (const item of target.inventory) {
    if (item?.id === 'blink_dagger' && isItemEnabled(item)) item.cooldown = Math.max(BLINK_DAMAGE_LOCK, item.cooldown);
  }
}

export function updateItems(state, hero, dt) {
  const ready = [];
  for (const item of hero.inventory) {
    if (!item) continue;
    item.cooldown = item.cooldown > dt + 1e-8 ? item.cooldown - dt : 0;
    if (item.backpackCooldown > dt + 1e-8) item.backpackCooldown -= dt;
    else if (item.backpackCooldown > 0) ready.push(item);
  }
  if (ready.length) changeInventory(hero, () => {
    for (const item of ready) item.backpackCooldown = 0;
  });
  for (const item of hero.backpack) {
    if (item) item.cooldown = item.cooldown > dt * BACKPACK_COOLDOWN_RATE + 1e-8
      ? item.cooldown - dt * BACKPACK_COOLDOWN_RATE : 0;
  }
  for (const item of hero.inventory) {
    if (item?.id !== 'bottle' || !isItemEnabled(item)) continue;
    if (hero.modifiers.fountainRejuvenation) item.charges = BOTTLE_CAPACITY;
    if (!item.storedRune) continue;
    item.storedRuneTimer = Math.max(0, item.storedRuneTimer - dt);
    if (item.storedRuneTimer <= 1e-8) activateStoredRune(state, hero, item);
  }
}
