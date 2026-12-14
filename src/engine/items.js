import { AGHANIM, ATTRIBUTE_STATS, BACKPACK_ACTIVATION_DELAY, BACKPACK_COOLDOWN_RATE,
  BLINK_COOLDOWN, BLINK_DAMAGE_LOCK, BLINK_OVERSHOOT_RANGE, BLINK_RANGE, BLOOD_GRENADE_RADIUS, HEALING_SALVE,
  isItemEnabled, isWtfMode, ITEM_CAST_RANGE, ITEM_EFFECT_DURATION, TANGO, WARD_VISION } from './config.js';
import { isPudge } from './heroes/pudge.js';
import { map } from './map.js';
import { distanceBetween } from './movement.js';
import { activateStoredRune, BOTTLE_CAPACITY } from './runes.js';
import { breakInvisibility, getCooldown, getManaCost, restoreHealth, restoreMana } from './modifiers.js';
import { queueSound } from './soundEvents.js';
import { isEntityVisible } from './vision.js';
import { getWardItem, getWardPlacementRange, SENTRY_ITEM, SENTRY_TRUE_SIGHT, SENTRY_VISION,
  SENTRY_VISION_DURATION, takeWardStock, WARD_ITEM } from './wards.js';
import { TP_COOLDOWN, TP_DURATION, TP_MANA, TP_SCROLL } from './tp.js';
import { BRANCH_RANGE, cutTree, PLANTED_LIFETIME, plantTree, TANGO_RANGE } from './trees.js';
import { syncAttackCooldown } from './attributes.js';
import { FULL_SELL_TIME } from './sellback.js';
import { getSoulLimit } from './talents.js';

export const ARCANE_BOOTS_RADIUS = 684;
const BASILIUS_AURA = Object.freeze({ permanent: true, manaRegen: 1 });

export const ITEMS = {
  [AGHANIM.scepter.id]: { name: "Aghanim's Scepter", cost: 4200, attributes: { all: 10 },
    stats: { maxHp: 175, maxMana: 175 },
    description: `Necromastery: +${AGHANIM.scepter.souls} к лимиту душ. Requiem of Souls: −${AGHANIM.scepter.cooldown} с КД. Волны возвращаются к точке каста, наносят ${AGHANIM.scepter.returnDamage * 100}% урона и исцеляют владельца на величину урона по вражеским героям.` },
  [AGHANIM.shard.id]: { name: "Aghanim's Shard", cost: 1400,
    description: `Shadowraze: −${AGHANIM.shard.razeCooldown} с КД при попадании по вражескому герою, −${AGHANIM.shard.slowPerStack * 100}% скорости передвижения цели за каждый стак.` },
  [TP_SCROLL]: { name: 'Town Portal Scroll', cost: 100, charges: 1,
    description: `Фонтан или живая союзная постройка. Подготовка ${TP_DURATION} с, ${TP_MANA} маны, КД ${TP_COOLDOWN} с.` },
  iron_branch: { name: 'Iron Branch', short: 'BR', cost: 50, attributes: { all: 1 }, treeRange: BRANCH_RANGE,
    description: `Сажает Счастливое деревце на ${PLANTED_LIFETIME} с. Дальность ${BRANCH_RANGE}. Двойное нажатие сажает перед героем.` },
  tango: { name: 'Tango', short: 'TG', cost: 90, charges: TANGO.charges, stackable: true,
    treeRange: TANGO_RANGE,
    description: `${TANGO.charges} заряда. Съедает дерево на расстоянии до ${TANGO_RANGE}. +${TANGO.hpRegen} HP/с на ${TANGO.duration} с или на ${TANGO.plantedDuration} с от дерева Iron Branch. Регенерация и время не складываются. При повторном применении сохраняется большее время. Урон не прерывает эффект.`,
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
  clarity: { name: 'Clarity', short: 'CL', cost: 50, charges: 1, stackable: true,
    description: '+6 MP/с на 25 с (150 маны). Повторное применение обновляет таймер. Урон вражеского героя или башни прерывает эффект. Урон крипов его не снимает.',
    buff: { remaining: 25, regeneration: { manaRegen: 6 }, breakOnDamage: true } },
  boots: { name: 'Boots of Speed', short: 'BS', cost: 500,
    description: '+45 к скорости передвижения. Бонус нескольких пар не складывается.',
    stats: { moveSpeed: 45 } },
  wraith_band: { name: 'Wraith Band', short: 'WB', cost: 505,
    description: '+1.5 брони дополнительно.',
    attributes: { str: 2, agi: 5, int: 2 }, stats: { armor: 1.5, attackSpeed: 5 } },
  [WARD_ITEM]: { name: 'Observer Ward', cost: 0, charges: 1, range: getWardPlacementRange(WARD_ITEM),
    description: `Открывает область радиусом ${WARD_VISION} на 3 минуты. Дальность установки ${getWardPlacementRange(WARD_ITEM)}.` },
  magic_stick: { name: 'Magic Stick', cost: 200, charges: 0, maxCharges: 10, cooldown: 13,
    description: 'До 10 зарядов от видимых вражеских кастов в радиусе 660. Восстанавливает 15 HP и маны за заряд. КД 13 с.' },
  magic_wand: { name: 'Magic Wand', cost: 450, charges: 0, maxCharges: 20, cooldown: 13,
    attributes: { all: 3 },
    description: 'До 20 зарядов, по 15 HP и маны за заряд. КД 13 с.' },
  power_treads: { name: 'Power Treads', cost: 1400, stats: { moveSpeed: 45, attackSpeed: 25 }, attributes: { str: 10, agi: 10, int: 10 }, treadAttr: 'str',
    description: 'Сила → Интеллект → Ловкость. Переключение сохраняет долю HP и маны.' },
  phase_boots: { name: 'Phase Boots', cost: 1450, cooldown: 8, duration: 3,
    stats: { moveSpeed: 45, attackDamage: 15, armor: 4 },
    description: 'Ближний бой: +55 MS и +20% MS при Phase. Дальний бой: +45 MS и +10% MS при Phase. Активный эффект на 3 с ускоряет поворот и позволяет проходить сквозь юнитов. КД 8 с.' },
  arcane_boots: { name: 'Arcane Boots', cost: 1500, cooldown: 50,
    stats: { moveSpeed: 50, maxMana: 150, manaRegen: 0.25 },
    description: 'Basilius Aura: +1 маны/с. Replenish Mana: 175 маны союзникам. Радиус обоих эффектов 684. КД 50 с.' },
  gloves: { name: 'Gloves of Haste', cost: 450, stats: { attackSpeed: 20 } },
  belt_of_strength: { name: 'Belt of Strength', cost: 450, attributes: { str: 6 } },
  boots_of_elves: { name: 'Band of Elvenskin', cost: 450, attributes: { agi: 6 } },
  robe: { name: 'Robe of the Magi', cost: 450, attributes: { int: 6 } },
  ogre_axe: { name: 'Ogre Axe', cost: 1000, attributes: { str: 10 } },
  blade_of_alacrity: { name: 'Blade of Alacrity', cost: 1000, attributes: { agi: 10 } },
  kaya: { name: 'Kaya', cost: 2000, attributes: { int: 16 },
    stats: { spellAmp: .12, manaRestoration: .30 } },
  sange: { name: 'Sange', cost: 2000, attributes: { str: 16 },
    stats: { slowResistance: .25, healthRestoration: .16 } },
  yasha: { name: 'Yasha', cost: 2000, attributes: { agi: 16 },
    stats: { attackSpeed: 15, moveSpeedRate: .10 } },
  kaya_and_sange: { name: 'Kaya and Sange', cost: 4000, attributes: { int: 16, str: 16 },
    stats: { spellAmp: .16, manaRestoration: .50, manaCostReduction: .25, slowResistance: .25, healthRestoration: .20 } },
  sange_and_yasha: { name: 'Sange and Yasha', cost: 4000, attributes: { str: 16, agi: 16 },
    stats: { slowResistance: .25, healthRestoration: .20, attackSpeed: 20, moveSpeedRate: .12 } },
  yasha_and_kaya: { name: 'Yasha and Kaya', cost: 4000, attributes: { agi: 16, int: 16 },
    stats: { spellAmp: .16, manaRestoration: .50, attackSpeed: 20, moveSpeedRate: .12, castSpeed: .25 } },
  infused_raindrops: { name: 'Infused Raindrops', cost: 225, charges: 6, cooldown: 7, stats: { manaRegen: 0.8 },
    description: '+0.8 маны/с. Блокирует до 120 магического урона от попадания ≥75. 6 зарядов, КД 7 с.' },
  blink_dagger: { name: 'Blink Dagger', cost: 2250, cooldown: BLINK_COOLDOWN, range: BLINK_RANGE,
    description: `Прыжок до ${BLINK_RANGE}. При клике дальше герой прыгает на ${BLINK_OVERSHOOT_RANGE}. КД ${BLINK_COOLDOWN} с. Урон вражеского героя блокирует прыжок на ${BLINK_DAMAGE_LOCK} с.` },
  [SENTRY_ITEM]: { name: 'Sentry Ward', cost: 50, charges: 1, stackable: true, range: getWardPlacementRange(SENTRY_ITEM),
    description: `Дальность установки ${getWardPlacementRange(SENTRY_ITEM)}. Живёт 420 с, выдерживает 2 удара. True Sight ${SENTRY_TRUE_SIGHT}. Наземный обзор ${SENTRY_VISION} действует первые ${SENTRY_VISION_DURATION} с.` },
  enchanted_mango: { name: 'Enchanted Mango', cost: 65, charges: 1, stackable: true, stackLimit: 3, mana: 100,
    description: 'Восстанавливает 100 маны. +0.4 HP/с за каждый заряд, до 3 зарядов в слоте.' },
  blood_grenade: { name: 'Blood Grenade', cost: 50, charges: 1, stackable: true, stackLimit: 3, cooldown: 10,
    stats: { maxHp: 50 }, range: ITEM_CAST_RANGE.blood_grenade, radius: BLOOD_GRENADE_RADIUS, speed: 1100, damage: 50, duration: 5, dps: 15, slow: 0.15,
    description: `50 маг. урона при взрыве, затем 15/с и −15% скорости на 5 с. Дальность ${ITEM_CAST_RANGE.blood_grenade}, радиус ${BLOOD_GRENADE_RADIUS}, КД 10 с.` },
  quelling_blade: { name: 'Quelling Blade', cost: 100, cooldown: 4, treeRange: ITEM_CAST_RANGE.quelling_blade,
    description: `+4 урона дальнего или +8 ближнего боя по целям, кроме героев и башен. Рубит дерево, дальность ${ITEM_CAST_RANGE.quelling_blade}, КД 4 с.` },
  circlet: { name: 'Circlet', cost: 155, attributes: { all: 2 } },
  slippers: { name: 'Slippers of Agility', cost: 140, attributes: { agi: 3 } },
  mantle: { name: 'Mantle of Intelligence', cost: 140, attributes: { int: 3 } },
  gauntlets: { name: 'Gauntlets of Strength', cost: 140, attributes: { str: 3 } },
  bracer: { name: 'Bracer', cost: 505, attributes: { str: 5, agi: 2, int: 2 }, stats: { attackDamage: 3, hpRegen: 0.75 } },
  null_talisman: { name: 'Null Talisman', cost: 505, attributes: { str: 2, agi: 2, int: 5 }, stats: { manaRegen: 1, maxManaRate: 0.03 } },
  wind_lace: { name: 'Wind Lace', cost: 250, stats: { moveSpeed: 20 },
    description: 'Бонус нескольких Wind Lace не складывается. Складывается с обувью.' },
  void_stone: { name: 'Void Stone', cost: 700, stats: { manaRegen: 1.75 } },
  staff_of_wizardry: { name: 'Staff of Wizardry', cost: 1000, attributes: { int: 10 } },
  cyclone: { name: "Eul's Scepter of Divinity", cost: 2625, attributes: { int: 10 }, stats: { moveSpeed: 20, manaRegen: 2.5 },
    manaCost: 175, cooldown: 23, range: ITEM_CAST_RANGE.cyclone, duration: 2.5, landingDamage: 50,
    description: `Cyclone поднимает цель на 2.5 с, рассеивает эффекты и прерывает каст. Враг при приземлении получает 50 маг. урона. Дальность ${ITEM_CAST_RANGE.cyclone}, 175 маны, КД 23 с.` },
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
  return spec.stackable || item.id === TP_SCROLL
    ? spec.cost * Math.max(0, item.charges ?? spec.charges) / spec.charges : spec.cost;
}

export function getSellPrice(item) {
  if (typeof item === 'string') return ITEMS[item].cost * 0.5;
  const heldCredit = (item.components ?? []).reduce((sum, part) => sum + ITEMS[part.id].cost, 0);
  return (getItemValue(item) - heldCredit) * (item.fullSellTimer > 0 ? 1 : 0.5);
}

const RECIPES = {
  magic_wand: ['recipe_magic_wand', 150, 'magic_stick', 'iron_branch', 'iron_branch'],
  wraith_band: ['recipe_wraith_band', 210, 'circlet', 'slippers'],
  bracer: ['recipe_bracer', 210, 'circlet', 'gauntlets'],
  null_talisman: ['recipe_null_talisman', 210, 'circlet', 'mantle'],
  cyclone: ['recipe_euls', 675, 'staff_of_wizardry', 'void_stone', 'wind_lace'],
  kaya: ['recipe_kaya', 550, 'staff_of_wizardry', 'robe'],
  sange: ['recipe_sange', 550, 'ogre_axe', 'belt_of_strength'],
  yasha: ['recipe_yasha', 550, 'blade_of_alacrity', 'boots_of_elves'],
  phase_boots: ['recipe_phase_boots', 950, 'boots'],
  arcane_boots: ['recipe_arcane_boots', 1000, 'boots'],
};
export const TREAD_COMPONENTS = { belt_of_strength: 'str', boots_of_elves: 'agi', robe: 'int' };
export const UPGRADE_COMPONENTS = {
  power_treads: ['boots', 'gloves', ...Object.keys(TREAD_COMPONENTS)],
  kaya_and_sange: ['kaya', 'sange'],
  sange_and_yasha: ['sange', 'yasha'],
  yasha_and_kaya: ['yasha', 'kaya'],
};
const DIRECT_RECIPE_PURCHASES = new Set(['phase_boots', 'arcane_boots']);
const UNIQUE_STATS = new Set(['spellAmp', 'manaRestoration', 'manaCostReduction', 'slowResistance',
  'healthRestoration', 'moveSpeedRate', 'castSpeed']);
for (const [result, [id, cost, ...parts]] of Object.entries(RECIPES)) {
  ITEMS[id] = { name: `Рецепт: ${ITEMS[result].name}`, cost, recipeFor: result,
    description: `Нужен для сборки ${ITEMS[result].name}.` };
  UPGRADE_COMPONENTS[result] = [...parts, id];
}

export function getRecipeComponents(id, ownedIds) {
  if (id !== 'power_treads') return UPGRADE_COMPONENTS[id];
  const attributePart = Object.keys(TREAD_COMPONENTS).find((part) => ownedIds.includes(part)) ?? 'belt_of_strength';
  return ['boots', 'gloves', attributePart];
}

export function isInBaseShop(hero) {
  const fountain = map.bases.find(({ faction }) => faction === hero.team);
  return distanceBetween(hero, fountain) <= map.fountainRadius;
}

function pendingItems(hero, state) {
  return [...hero.stash, ...(state?.couriers?.[hero.team]?.cargo ?? [])];
}

export function hasPendingShard(hero, state) {
  const isShard = (item) => item?.id === AGHANIM.shard.id;
  return Boolean(hero.stash?.some(isShard) || state?.couriers?.[hero.team]?.cargo?.some(isShard));
}

function carriedItems(hero) {
  return [hero.inventory, hero.backpack];
}

function assemblyStorages(hero, remote = false) {
  if (remote) return [hero.stash];
  const carried = carriedItems(hero);
  return isInBaseShop(hero) ? [...carried, hero.stash] : carried;
}

export function isItemReserved(hero, item, state) {
  return pendingItems(hero, state).some((order) => order?.components?.includes(item));
}

export function getAvailableItems(hero, state) {
  const pending = pendingItems(hero, state);
  const reserved = new Set(pending.flatMap((item) => item?.components ?? []));
  return [...hero.inventory, ...hero.backpack, ...pending].filter((item) => item && !reserved.has(item));
}

function canStack(item, itemId, charges = ITEMS[itemId].charges) {
  return item?.id === itemId && (ITEMS[itemId].stackable || itemId === WARD_ITEM || itemId === TP_SCROLL)
    && item.charges + charges <= (ITEMS[itemId].stackLimit ?? Infinity);
}

function findDestination(storages, itemId, components, charges) {
  for (const storage of storages) {
    const slot = storage.findIndex((item) => canStack(item, itemId, charges));
    if (slot >= 0) return { storage, slot };
  }
  for (const storage of storages) {
    const componentSlot = components.map((part) => storage.indexOf(part)).find((slot) => slot >= 0);
    const slot = componentSlot ?? storage.indexOf(null);
    if (slot >= 0) return { storage, slot };
  }
  return null;
}

function purchasePlan(hero, itemId, state, delivery, completeRecipe) {
  const remote = (state?.mode === 'duel' || state?.mode === 'multiplayer'
    || delivery || (state?.mode === 'sandbox' && itemId === AGHANIM.shard.id)) && !isInBaseShop(hero);
  const pending = pendingItems(hero, state);
  const components = [];
  const recipe = RECIPES[itemId];
  if (!recipe || completeRecipe || DIRECT_RECIPE_PURCHASES.has(itemId)) {
    const available = getAvailableItems(hero, state);
    const parts = getRecipeComponents(itemId, available.map((item) => item.id)) ?? [];
    for (const id of (recipe && !completeRecipe ? parts.slice(0, -1) : parts)) {
      const index = available.findIndex((item) => item.id === id);
      if (index >= 0) components.push(...available.splice(index, 1));
    }
  }
  const credit = components.reduce((sum, item) => sum + ITEMS[item.id].cost, 0);
  const storages = remote ? [hero.stash] : carriedItems(hero);
  if (!remote && isInBaseShop(hero) && components.some((part) => hero.stash.includes(part))) storages.push(hero.stash);
  let destination = findDestination(storages, itemId, components);
  if (!destination && !remote && !delivery && itemId !== TP_SCROLL && itemId !== AGHANIM.shard.id) {
    destination = findDestination([hero.stash], itemId, components);
  }
  return { remote, components, price: ITEMS[itemId].cost - credit, destination, pending };
}

export function getItemPrice(hero, itemId, state, completeRecipe = false) {
  return purchasePlan(hero, itemId, state, false, completeRecipe).price;
}

export function canBuyItem(hero, itemId, state, delivery = false, completeRecipe = false) {
  if (!hero || !Object.hasOwn(ITEMS, itemId)) return false;
  if (!completeRecipe && Object.hasOwn(RECIPES, itemId) && !DIRECT_RECIPE_PURCHASES.has(itemId)) return false;
  const { price, destination, remote, pending, components } = purchasePlan(hero, itemId, state, delivery, completeRecipe);
  if (itemId === AGHANIM.shard.id) {
    return !(state?.matchTime < 0) && hero.gold >= price && !hero.hasAghsShard
      && !pending.some((item) => item?.id === itemId) && (!remote || Boolean(destination));
  }
  return hero.gold >= price && Boolean(destination || (!remote && itemId === TP_SCROLL)
    || (!components.length && findAssembly(hero, assemblyStorages(hero, remote), state, { id: itemId })))
    && (itemId !== WARD_ITEM || state?.wardShop[hero.team].stock > 0)
    && (itemId !== 'bottle' || ![...hero.inventory, ...hero.backpack, ...pending].some((item) => item?.id === 'bottle'));
}

function inventoryStats(hero) {
  const { inventory } = hero;
  const bonuses = {};
  const points = { str: 0, agi: 0, int: 0 };
  for (const item of inventory) {
    if (!isItemEnabled(item)) continue;
    const { stats, attributes } = ITEMS[item.id];
    const active = item.treadAttr ? { [item.treadAttr]: attributes[item.treadAttr] } : attributes;
    for (const key of Object.keys(points)) points[key] += (active?.[key] ?? 0) + (active?.all ?? 0);
    if (item.id === 'enchanted_mango') bonuses.hpRegen = (bonuses.hpRegen ?? 0) + 0.4 * item.charges;
    for (const [key, value] of Object.entries(stats ?? {})) {
      const speedGroup = item.id === 'wind_lace' ? 'laceSpeed' : item.id === 'cyclone' ? 'cycloneSpeed' : 'bootsSpeed';
      if (key === 'moveSpeed') {
        const speed = item.id === 'phase_boots' && !hero.projectileSpeed ? 55 : value;
        bonuses[speedGroup] = Math.max(bonuses[speedGroup] ?? 0, speed);
      } else if (UNIQUE_STATS.has(key)) bonuses[key] = Math.max(bonuses[key] ?? 0, value);
      else bonuses[key] = (bonuses[key] ?? 0) + value;
    }
  }
  for (const [key, value] of Object.entries(getAttributeBonuses(points))) {
    if (key !== 'attackSpeed') bonuses[key] = (bonuses[key] ?? 0) + value;
  }
  if (isPudge(hero)) bonuses.attackDamage = (bonuses.attackDamage ?? 0) + points.str - points.agi;
  bonuses.moveSpeed = (bonuses.bootsSpeed ?? 0) + (bonuses.laceSpeed ?? 0) + (bonuses.cycloneSpeed ?? 0);
  delete bonuses.bootsSpeed;
  delete bonuses.laceSpeed;
  delete bonuses.cycloneSpeed;
  return { bonuses, points };
}

function changeInventory(hero, change) {
  const before = inventoryStats(hero);
  const { maxHp, maxMana } = hero;
  change();
  if (hero.blinkDamageLock > 0) applyBlinkLock(hero);
  const after = inventoryStats(hero);
  hero.maxMana = maxMana / (1 + (before.bonuses.maxManaRate ?? 0));
  for (const key of new Set([...Object.keys(before.bonuses), ...Object.keys(after.bonuses)])) {
    if (key === 'maxManaRate') continue;
    const delta = (after.bonuses[key] ?? 0) - (before.bonuses[key] ?? 0);
    const stat = key === 'attackSpeed' ? 'attackSpeedBonus' : key;
    if (delta) hero[stat] = (hero[stat] ?? 0) + delta;
  }
  hero.maxManaRate = after.bonuses.maxManaRate ?? 0;
  hero.maxMana *= 1 + hero.maxManaRate;
  hero.bonusAttributes = after.points;
  hero.souls = Math.min(hero.souls, getSoulLimit(hero));
  syncAttackCooldown(hero);
  if (hero.alive && hero.maxHp !== maxHp) {
    hero.hp = hero.hp / maxHp * hero.maxHp;
  }
  if (hero.maxMana !== maxMana) {
    hero.mana = hero.mana / maxMana * hero.maxMana;
  }
}

function replaceItem(hero, index, next) {
  changeInventory(hero, () => { hero.inventory[index] = next; });
}

function findAssembly(hero, storages, state, incoming, cargo = []) {
  if (incoming && !Object.values(UPGRADE_COMPONENTS).some((parts) => parts.includes(incoming.id))) return null;
  const available = storages.flat().concat(cargo).filter((item) => item && !item.components?.length
    && !isItemReserved(hero, item, state));
  if (incoming) available.push(incoming);
  const ids = available.map((item) => item.id);
  for (const result of Object.keys(UPGRADE_COMPONENTS)) {
    const required = getRecipeComponents(result, ids);
    if (incoming && !required.includes(incoming.id)) continue;
    const matched = [];
    for (const id of required) {
      const part = available.find((item) => item.id === id && !matched.includes(item));
      if (!part) break;
      matched.push(part);
    }
    if (matched.length !== required.length || (incoming && !matched.includes(incoming))) continue;
    const destination = findDestination(storages, result, matched);
    if (destination) return { result, matched, ...destination };
  }
  return null;
}

function assemble(hero, storages, state, incoming, cargo = []) {
  const craft = findAssembly(hero, storages, state, incoming, cargo);
  if (!craft) return false;
  const { result, matched, storage, slot } = craft;
  const stick = matched.find((item) => item.id === 'magic_stick');
  const treadAttr = result === 'power_treads' && TREAD_COMPONENTS[matched[2].id];
  const backpackCooldown = storage === hero.inventory
    ? Math.max(...matched.map((item) => item.backpackCooldown ?? 0)) : 0;
  changeInventory(hero, () => {
    for (const slots of storages) {
      for (const part of matched) {
        const index = slots.indexOf(part);
        if (index >= 0) slots[index] = null;
      }
    }
    for (const part of matched) {
      const index = cargo.indexOf(part);
      if (index >= 0) cargo.splice(index, 1);
    }
    storage[slot] = { id: result, instance: state && ++state.itemSequence,
      charges: stick?.charges ?? ITEMS[result].charges ?? null,
      fullSellTimer: Math.min(...matched.map((item) => item.fullSellTimer ?? 0)),
      cooldown: stick?.cooldown ?? 0, backpackCooldown, storedRune: null, storedRuneTimer: 0,
      ...(treadAttr && { treadAttr }) };
  });
  if (hero.quickbuyTarget === result) hero.quickbuyTarget = null;
  assemble(hero, storages, state, undefined, cargo);
  return true;
}

export function assembleShopItems(hero, state) {
  return assemble(hero, [...carriedItems(hero), hero.stash], state);
}

export function buyItem(hero, itemId, state, delivery = false, completeRecipe = false) {
  if (!canBuyItem(hero, itemId, state, delivery, completeRecipe)) return false;
  if (itemId === WARD_ITEM && !takeWardStock(state, hero.team)) return false;
  const { remote, components, price, destination } = purchasePlan(hero, itemId, state, delivery, completeRecipe);
  const { charges = null, treadAttr } = ITEMS[itemId];
  hero.gold -= price;
  if (!remote && itemId === AGHANIM.shard.id) {
    hero.hasAghsShard = true;
    return true;
  }
  const item = { id: itemId, instance: state && ++state.itemSequence,
    charges, cooldown: 0, storedRune: null, storedRuneTimer: 0,
    fullSellTimer: Math.min(FULL_SELL_TIME, ...components.map((part) => part.fullSellTimer ?? 0)) };
  if (itemId === 'blood_grenade' && state && hero.grenadeReadyAt > state.matchTime) {
    item.cooldown = hero.grenadeReadyAt - state.matchTime;
  }
  if (treadAttr) item.treadAttr = TREAD_COMPONENTS[components.find((part) => Object.hasOwn(TREAD_COMPONENTS, part.id))?.id] ?? treadAttr;
  const storages = assemblyStorages(hero, remote);
  if (!components.length && assemble(hero, storages, state, item)) return true;
  const stack = !remote && itemId === TP_SCROLL ? hero.tpSlot : destination.storage[destination.slot];
  if (canStack(stack, itemId)) {
    const merge = () => mergeCharges(stack, item);
    if (destination?.storage === hero.inventory) changeInventory(hero, merge);
    else merge();
    return true;
  }
  const courier = state?.couriers?.[hero.team];
  if (courier && components.some((part) => courier.cargo.includes(part))) {
    courier.cargo = courier.cargo.filter((part) => !components.includes(part));
  }
  const consumed = components.flatMap((part) => [part, ...(part.components ?? [])]);
  if (remote) {
    const held = consumed.filter((part) => carriedItems(hero).some((storage) => storage.includes(part)));
    settleOrder(hero, item, consumed.filter((part) => !held.includes(part)));
    item.components = held;
    destination.storage[destination.slot] = item;
  } else {
    equipItem(hero, item, destination, consumed);
  }
  assemble(hero, storages, state);
  return true;
}

function settleOrder(hero, item, components) {
  const stick = components.find((part) => part.id === 'magic_stick');
  if (stick) {
    item.charges = stick.charges;
    item.cooldown = stick.cooldown;
  }
  for (const part of components) {
    item.fullSellTimer = Math.min(item.fullSellTimer ?? 0, part.fullSellTimer ?? 0);
    if (part.backpackCooldown > (item.backpackCooldown ?? 0)) item.backpackCooldown = part.backpackCooldown;
    const storage = [...carriedItems(hero), hero.stash].find((slots) => slots.includes(part));
    if (storage) storage[storage.indexOf(part)] = null;
  }
  delete item.components;
}

function equipItem(hero, item, { storage, slot }, components) {
  changeInventory(hero, () => {
    settleOrder(hero, item, components);
    storage[slot] = item;
  });
}

function mergeCharges(target, source) {
  const incomingTimer = source.fullSellTimer ?? 0;
  target.fullSellTimer = target.charges > 0 ? Math.min(target.fullSellTimer ?? 0, incomingTimer) : incomingTimer;
  target.charges += source.charges;
  if (target.id === 'blood_grenade') target.cooldown = Math.max(target.cooldown ?? 0, source.cooldown ?? 0);
}

export function deliverItem(hero, item, state) {
  if (item.id === AGHANIM.shard.id) {
    hero.hasAghsShard = true;
    return true;
  }
  if (item.id === TP_SCROLL) {
    mergeCharges(hero.tpSlot, item);
    return true;
  }
  const components = item.components ?? [];
  const storages = assemblyStorages(hero);
  if (!components.length && assemble(hero, storages, state, item)) return true;
  const destination = findDestination(carriedItems(hero), item.id, components, item.charges);
  if (!destination) return false;
  const { storage, slot } = destination;
  if (canStack(storage[slot], item.id, item.charges)) changeInventory(hero, () => mergeCharges(storage[slot], item));
  else {
    equipItem(hero, item, destination, components);
    assemble(hero, storages, state);
  }
  return true;
}

export function canReceiveItem(hero, item, state) {
  if (item.id === AGHANIM.shard.id || item.id === TP_SCROLL) return true;
  const components = item.components ?? [];
  return Boolean(findDestination(carriedItems(hero), item.id, components, item.charges)
    || (!components.length && findAssembly(hero, assemblyStorages(hero), state, item)));
}

export function deliverCargo(hero, cargo, state) {
  while (assemble(hero, carriedItems(hero), state, undefined, cargo)) {
    // A single delivery may complete several independent recipes.
  }
  return cargo.filter((item) => !deliverItem(hero, item, state));
}

const ITEM_STORAGES = ['inventory', 'backpack', 'stash'];

export function sellItem(hero, slotIndex, state, location = 'inventory') {
  if (typeof location === 'boolean') location = location ? 'stash' : 'inventory';
  if (!ITEM_STORAGES.includes(location) || (location === 'stash' && (!hero?.alive || !isInBaseShop(hero)))) return false;
  const storage = hero?.[location];
  const item = Number.isInteger(slotIndex) && storage?.[slotIndex];
  if (!item || item.id === AGHANIM.shard.id || isItemReserved(hero, item, state)) return false;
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
  if (fromStash && !toStash && [TP_SCROLL, AGHANIM.shard.id].includes(item.id)) {
    deliverItem(hero, item, state);
    source[from.slot] = null;
    return true;
  }
  const stacking = canStack(target, item.id, item.charges);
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
      mergeCharges(target, item);
      if (to.storage === 'inventory') {
        const delay = from.storage === 'backpack' && !atBase ? BACKPACK_ACTIVATION_DELAY : item.backpackCooldown ?? 0;
        if (from.storage === 'backpack' && atBase) target.backpackCooldown = 0;
        else if (delay > (target.backpackCooldown ?? 0)) target.backpackCooldown = delay;
      }
      source[from.slot] = null;
    } else {
      const movingTp = completing?.id === TP_SCROLL;
      const absorbingShard = completing?.id === AGHANIM.shard.id;
      if (movingTp || absorbingShard) deliverItem(hero, completing, state);
      const swap = movingTp || absorbingShard || components.includes(target) ? null : target;
      activation(item, from.storage, to.storage);
      activation(swap, to.storage, from.storage);
      source[from.slot] = swap;
      destination[to.slot] = components.includes(item) ? null : item;
    }
  });
  assemble(hero, assemblyStorages(hero), state);
  return true;
}

export function useItem(state, hero, slotIndex) {
  if (!hero?.alive || hero.modifiers.cyclone || hero.modifiers.fear || hero.modifiers.hookPull
    || hero.modifiers.dismembered || hero.modifiers.stun || !Number.isInteger(slotIndex)) return false;
  const item = hero.inventory[slotIndex];
  const wtf = isWtfMode(state, hero);
  if (!isItemEnabled(item) || (!wtf && item.cooldown > 0)) return false;
  if (item.id === 'cyclone') return wtf || hero.mana >= getManaCost(hero, ITEMS.cyclone.manaCost) ? 'cycloneTarget' : false;
  if (hero.tpChannel && item.id !== 'power_treads') return false;
  if (getWardItem(hero, slotIndex)) return 'wardPlacement';
  if (item.id === 'blood_grenade') return 'grenadePlacement';
  if (item.id === 'blink_dagger') return 'blinkPlacement';
  if (getTreeItem(state, hero, slotIndex)) return item.id === 'iron_branch' ? 'treePlacement' : 'treeTarget';
  if (item.id === 'power_treads') {
    breakInvisibility(hero);
    item.fullSellTimer = 0;
    changeInventory(hero, () => { item.treadAttr = NEXT_TREAD[item.treadAttr]; });
    queueSound(state, 'treads_toggle', hero);
    return true;
  }
  if (item.id === 'phase_boots' || item.id === 'arcane_boots') {
    breakInvisibility(hero);
    item.fullSellTimer = 0;
    item.cooldown = wtf ? 0 : getCooldown(hero, ITEMS[item.id].cooldown);
    if (item.id === 'phase_boots') {
      const { duration } = ITEMS.phase_boots;
      hero.modifiers.phase = { remaining: duration, duration, moveSpeedRate: hero.projectileSpeed ? .10 : .20 };
    } else {
      for (const ally of state.units) {
        if (!ally.alive || ally.team !== hero.team || !Number.isFinite(ally.maxMana)
          || distanceBetween(ally, hero) > ARCANE_BOOTS_RADIUS) continue;
        restoreMana(ally, 175);
        addItemEffect(state, 'replenish_mana', ally, ally === hero);
      }
    }
    return true;
  }
  if (item.id === 'infused_raindrops' || (!item.charges && !item.storedRune)) return false;
  breakInvisibility(hero);
  if (item.id === 'bottle' && activateStoredRune(state, hero, item)) return true;

  const { buff, heal, mana, maxCharges, cooldown } = ITEMS[item.id];
  if (maxCharges) {
    item.fullSellTimer = 0;
    const amount = item.charges * 15;
    restoreHealth(hero, amount);
    restoreMana(hero, amount);
    item.charges = 0;
    item.cooldown = wtf ? 0 : getCooldown(hero, cooldown);
    addItemEffect(state, 'stick_use', hero);
    return true;
  }
  if (heal) restoreHealth(hero, heal);
  if (mana) {
    restoreMana(hero, mana);
    addItemEffect(state, 'mango', hero, false);
    queueSound(state, 'consume', hero);
  }
  if (buff) hero.modifiers[item.id] = { ...buff };
  if (buff || heal) addItemEffect(state, item.id === 'clarity' ? 'replenish_mana' : 'heal', hero, false);
  if (buff || heal) {
    if (item.id === 'bottle') queueSound(state, 'bottle', hero);
    else queueSound(state, 'consume', hero, false, { variant: item.id });
  }
  consumeItemCharge(hero, slotIndex);
  return true;
}

export function consumeItemCharge(hero, slot) {
  const item = hero.inventory[slot];
  changeInventory(hero, () => {
    item.fullSellTimer = 0;
    if (--item.charges <= 0 && item.id !== 'bottle') hero.inventory[slot] = null;
  });
}

export function getTreeItem(state, hero, slot) {
  const item = Number.isInteger(slot) && hero?.inventory[slot];
  if (!isItemEnabled(item)) return null;
  if (item?.id === 'tango' && item.charges > 0) return item;
  if (item?.id === 'quelling_blade' && (item.cooldown <= 0 || isWtfMode(state, hero))) return item;
  if (item?.id === 'iron_branch' && !isItemReserved(hero, item, state)) return item;
  return null;
}

export function castTreeItem(state, hero, { slot, item, target }) {
  if (!hero.alive || getTreeItem(state, hero, slot) !== item
    || distanceBetween(hero, target) > ITEMS[item.id].treeRange + 1e-7) return false;
  if (item.id === 'iron_branch') {
    if (!plantTree(state, target.x, target.y)) return false;
    breakInvisibility(hero);
    item.fullSellTimer = 0;
    replaceItem(hero, slot, null);
    return true;
  }
  if (!cutTree(target, state)) return false;
  breakInvisibility(hero);
  if (item.id === 'quelling_blade') {
    item.cooldown = isWtfMode(state, hero) ? 0 : getCooldown(hero, ITEMS[item.id].cooldown);
    item.fullSellTimer = 0;
  }
  else {
    const duration = target.isPlanted ? TANGO.plantedDuration : TANGO.duration;
    const current = hero.modifiers.tango;
    if (!current || duration > current.remaining) {
      hero.modifiers.tango = { ...ITEMS.tango.buff, remaining: duration, duration };
    }
    consumeItemCharge(hero, slot);
  }
  const cut = { x: target.x, y: target.y, team: hero.team, biome: target.biome };
  addItemEffect(state, 'tree_cut', cut, false);
  queueSound(state, 'tree_cut', cut, false, { variant: item.id });
  return true;
}

export function addItemEffect(state, id, source, playSound = true, departure = false) {
  state.itemEffects.push({ id, departure, x: source.x, y: source.y, team: source.team,
    ...(source.type === 'hero' && { unitId: source.id }),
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
  item.fullSellTimer = 0;
  item.cooldown = isWtfMode(state, target) ? 0 : getCooldown(target, ITEMS[item.id].cooldown);
  if (--item.charges === 0) replaceItem(target, slot, null);
  addItemEffect(state, 'raindrop_block', target);
  return Math.max(0, damage - 120);
}

function applyBlinkLock(hero) {
  for (const item of hero.inventory) {
    if (item?.id === 'blink_dagger') item.cooldown = Math.max(hero.blinkDamageLock, item.cooldown);
  }
}

export function delayBlinkOnDamage(state, target, attacker, damage) {
  if (target.type !== 'hero' || attacker?.type !== 'hero' || target.team === attacker.team || damage <= 0) return;
  if (isWtfMode(state, target)) return;
  target.blinkDamageLock = BLINK_DAMAGE_LOCK;
  applyBlinkLock(target);
}

export function updateBasiliusAura(state) {
  const sources = state.units.filter((unit) => unit.alive && unit.type === 'hero'
    && unit.inventory.some((item) => item?.id === 'arcane_boots' && isItemEnabled(item)));
  for (const hero of state.units) {
    if (!Number.isFinite(hero.maxMana) || hero.team === 'neutral') continue;
    if (hero.alive && sources.some((source) => source.team === hero.team
      && distanceBetween(source, hero) <= ARCANE_BOOTS_RADIUS)) {
      hero.modifiers.basilius = BASILIUS_AURA;
    } else delete hero.modifiers.basilius;
  }
}

export function updateItems(state, hero, dt) {
  const ready = [];
  if (hero.blinkDamageLock) hero.blinkDamageLock = hero.blinkDamageLock > dt + 1e-8 ? hero.blinkDamageLock - dt : 0;
  const cargo = state.couriers?.[hero.team]?.cargo ?? [];
  for (const storage of [hero.inventory, hero.backpack, hero.stash, cargo]) {
    const elapsed = storage === hero.backpack ? dt * BACKPACK_COOLDOWN_RATE : dt;
    for (const item of storage) {
      if (!item) continue;
      item.cooldown = item.cooldown > elapsed + 1e-8 ? item.cooldown - elapsed : 0;
      if (storage === hero.inventory) {
        if (item.backpackCooldown > dt + 1e-8) item.backpackCooldown -= dt;
        else {
          if (item.backpackCooldown > 0) ready.push(item);
          if (item.id === 'bottle' && hero.modifiers.fountainRejuvenation) item.charges = BOTTLE_CAPACITY;
        }
      }
      if (!item.storedRune) continue;
      item.storedRuneTimer = Math.max(0, item.storedRuneTimer - dt);
      if (hero.alive && item.storedRuneTimer <= 1e-8) activateStoredRune(state, hero, item);
    }
  }
  if (ready.length) changeInventory(hero, () => {
    for (const item of ready) item.backpackCooldown = 0;
  });
}
